/**
 * Création / modification d'un profil.
 *
 * 1. L'utilisateur saisit son nom.
 * 2. Il recherche son véhicule dans le moteur de recherche.
 * 3. Les caractéristiques trouvées pré-remplissent le formulaire.
 * 4. Il les vérifie / corrige, puis VALIDE : le profil est enregistré.
 *
 * Le clavier affiché s'adapte au champ actif : clavier texte (AZERTY,
 * QWERTY ou arabe selon la langue) ou pavé numérique pour les valeurs techniques.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { evseApi } from '../api/evseApi.js';
import { useTouchFields } from '../hooks/useTouchFields.js';
import { usePreferences } from '../i18n/PreferencesContext.jsx';
import { Header } from '../components/Header.jsx';
import { Button } from '../components/Button.jsx';
import { Icon } from '../components/Icon.jsx';
import { TouchField } from '../components/TouchField.jsx';
import { NumericKeypad } from '../components/NumericKeypad.jsx';
import { VirtualKeyboard } from '../components/VirtualKeyboard.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { ErrorMessage } from '../components/ErrorMessage.jsx';
import { vehicleLabel } from '../utils/format.js';

const EMPTY_FORM = {
  name: '',
  search: '',
  brand: '',
  model: '',
  batteryKwh: '',
  acMaxPowerKw: '',
  maxCurrentA: '',
  phases: '1',
};

const FIELD_RULES = {
  name: { maxLength: 30 },
  search: { maxLength: 40 },
  brand: { maxLength: 30 },
  model: { maxLength: 40 },
  batteryKwh: { numeric: true, maxLength: 5 },
  acMaxPowerKw: { numeric: true, maxLength: 4 },
  maxCurrentA: { numeric: true, maxLength: 3 },
  phases: { numeric: true, maxLength: 1 },
};

/** Convertit un VehicleSpec en valeurs de formulaire (chaînes). */
const vehicleToFields = (v) => ({
  brand: v.brand,
  model: v.model,
  batteryKwh: String(v.batteryKwh),
  acMaxPowerKw: String(v.acMaxPowerKw),
  maxCurrentA: String(v.maxCurrentA),
  phases: String(v.phases),
});

export function ProfileEditScreen() {
  const { id } = useParams(); // undefined => création
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { t, formatNumber } = usePreferences();

  const rules = useMemo(() => FIELD_RULES, []);
  const form = useTouchFields(EMPTY_FORM, rules);
  const { values, setValues } = form;

  const [years, setYears] = useState('');
  const [results, setResults] = useState([]);
  const [brands, setBrands] = useState([]);
  // Recherche sur Internet : 'idle' | 'loading' | 'done' | 'error'
  const [web, setWeb] = useState({ status: 'idle', results: [], error: null });
  // Champs à vérifier (valeurs estimées lors d'une recherche Internet)
  const [estimated, setEstimated] = useState([]);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Chargement du profil existant
  useEffect(() => {
    if (!isEdit) return;
    evseApi
      .getProfile(id)
      .then((p) => {
        setValues({ ...EMPTY_FORM, name: p.name, ...vehicleToFields(p.vehicle) });
        setYears(p.vehicle.years ?? '');
      })
      .catch(setError);
  }, [id, isEdit, setValues]);

  // Marques proposées en boutons tant que la recherche est vide
  useEffect(() => {
    evseApi.listBrands().then(setBrands).catch(() => setBrands([]));
  }, []);

  // Recherche véhicule dès la 1re lettre (avec un petit délai pour ne pas
  // interroger le backend à chaque touche). Le backend tolère les fautes,
  // les alias (« vw ») et les noms de marque en arabe.
  const query = values.search.trim();
  useEffect(() => {
    setWeb({ status: 'idle', results: [], error: null }); // nouvelle recherche
    if (query === '') {
      setResults([]);
      return undefined;
    }
    const timer = setTimeout(() => {
      evseApi.searchVehicles(query).then(setResults).catch(() => setResults([]));
    }, 180);
    return () => clearTimeout(timer);
  }, [query]);

  const pickBrand = (brand) => {
    form.setValue('search', `${brand} `);
    form.setActive('search');
  };

  /** Recherche sur Internet (auto-data.net + Wikipédia), lancée par l'utilisateur. */
  const searchWeb = async () => {
    setWeb({ status: 'loading', results: [], error: null });
    try {
      const found = await evseApi.searchVehiclesWeb(query);
      setWeb({ status: 'done', results: found, error: null });
    } catch (err) {
      setWeb({ status: 'error', results: [], error: err });
    }
  };

  const selectVehicle = (vehicle) => {
    setValues((prev) => ({ ...prev, ...vehicleToFields(vehicle), search: '' }));
    setYears(vehicle.years ?? '');
    setResults([]);
    const toCheck = vehicle.estimated ?? [];
    setEstimated(toCheck);
    // invite à vérifier les valeurs (en priorité celles qui sont estimées)
    form.setActive(toCheck[0] ?? 'batteryKwh');
  };

  /** Touche du clavier : un champ estimé modifié par l'utilisateur n'est plus « à vérifier ». */
  const handleKey = (key) => {
    setEstimated((list) => list.filter((name) => name !== form.active));
    form.press(key);
  };

  /** Ligne de résultat (catalogue local ou Internet). */
  const renderVehicle = (v, fromWeb = false) => (
    <li key={`${fromWeb ? 'web' : 'local'}-${v.brand}-${v.model}-${v.years}`}>
      <button type="button" onClick={() => selectVehicle(v)}>
        <Icon name={fromWeb ? 'globe' : 'car'} size={22} />
        <span className="search-results__text">
          <strong>{vehicleLabel(v)}</strong>
          <span dir="ltr">
            {v.years} · {formatNumber(v.batteryKwh)} kWh · {formatNumber(v.acMaxPowerKw)} kW
            {v.estimated?.includes('acMaxPowerKw') ? '?' : ''} · {v.phases === 3 ? '3~' : '1~'}
          </span>
          {v.sources?.length > 0 && (
            <span className="search-results__source">
              {t('profile.source')} : {v.sources.map((src) => src.name).join(' + ')}
            </span>
          )}
        </span>
      </button>
    </li>
  );

  const save = async () => {
    setError(null);
    setSaving(true);
    const profile = {
      name: values.name,
      vehicle: {
        brand: values.brand,
        model: values.model,
        years,
        batteryKwh: values.batteryKwh,
        acMaxPowerKw: values.acMaxPowerKw,
        maxCurrentA: values.maxCurrentA,
        phases: values.phases,
      },
    };
    try {
      // La validation détaillée est faite par le backend (une seule source de vérité)
      if (isEdit) await evseApi.updateProfile(id, profile);
      else await evseApi.createProfile(profile);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err);
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      await evseApi.deleteProfile(id);
      navigate('/', { replace: true });
    } catch (err) {
      setConfirmDelete(false);
      setError(err);
    }
  };

  const numericActive = form.isNumeric(form.active);

  return (
    <div className="screen">
      <Header title={isEdit ? t('profile.titleEdit') : t('profile.titleNew')} onBack={() => navigate(-1)} />

      <main className="screen__body profile-edit">
        <section className="profile-edit__left">
          <h3 className="section-title">
            <Icon name="user" size={20} /> {t('profile.you')}
          </h3>
          <TouchField
            label={t('fields.name')}
            required
            placeholder={t('profile.namePlaceholder')}
            {...form.bind('name')}
          />
          <TouchField
            label={t('profile.search')}
            icon="search"
            placeholder={t('profile.searchPlaceholder')}
            {...form.bind('search')}
          />
          {query === '' ? (
            <div className="brand-picker">
              <span className="brand-picker__label">{t('profile.brands')}</span>
              <div className="brand-picker__list">
                {brands.map(({ brand, count }) => (
                  <button key={brand} type="button" className="brand-chip" onClick={() => pickBrand(brand)}>
                    {brand}
                    <small>{count}</small>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <ul className="search-results">
              {results.length > 0 && (
                <li className="search-results__count">{t('profile.resultCount', { count: results.length })}</li>
              )}
              {results.map((v) => renderVehicle(v))}
              {results.length === 0 && web.status !== 'done' && <li className="muted">{t('profile.noResult')}</li>}

              {/* Recherche sur Internet */}
              {web.status === 'idle' && query.length >= 2 && (
                <li>
                  <button type="button" className="web-search-btn" onClick={searchWeb}>
                    <Icon name="globe" size={22} />
                    <span className="search-results__text">
                      <strong>{t('profile.webSearch')}</strong>
                      <span>{t('profile.webSearchHint')}</span>
                    </span>
                  </button>
                </li>
              )}
              {web.status === 'loading' && (
                <li className="web-status">
                  <span className="spinner" /> {t('profile.webSearching')}
                </li>
              )}
              {web.status === 'done' && (
                <>
                  <li className="search-results__count search-results__count--web">
                    <Icon name="globe" size={16} />{' '}
                    {web.results.length > 0
                      ? t('profile.webResultCount', { count: web.results.length })
                      : t('profile.webNone')}
                  </li>
                  {web.results.map((v) => renderVehicle(v, true))}
                </>
              )}
              {web.status === 'error' && (
                <li>
                  <ErrorMessage error={web.error} />
                </li>
              )}
            </ul>
          )}
          {/* Erreur à gauche : le bouton Valider reste visible au-dessus du clavier */}
          <ErrorMessage error={error} />
        </section>

        <section className="profile-edit__right">
          <h3 className="section-title">
            <Icon name="car" size={20} /> {t('profile.vehicle')}
            {estimated.length > 0 ? (
              <span className="section-title__hint section-title__hint--warning">
                <Icon name="alert" size={16} /> {t('profile.estimatedCharger')}
              </span>
            ) : (
              <span className="section-title__hint">{t('profile.verify')}</span>
            )}
          </h3>
          <div className="form-grid">
            <TouchField label={t('fields.brand')} required {...form.bind('brand')} />
            <TouchField label={t('fields.model')} required {...form.bind('model')} />
            <TouchField label={t('fields.batteryKwh')} unit="kWh" required {...form.bind('batteryKwh')} />
            <TouchField
              label={t('fields.acMaxPowerKw')}
              unit="kW"
              required
              warning={estimated.includes('acMaxPowerKw')}
              {...form.bind('acMaxPowerKw')}
            />
            <TouchField
              label={t('fields.maxCurrentA')}
              unit="A"
              required
              warning={estimated.includes('maxCurrentA')}
              {...form.bind('maxCurrentA')}
            />
            <TouchField
              label={t('fields.phases')}
              required
              warning={estimated.includes('phases')}
              {...form.bind('phases')}
            />
          </div>
          <div className="actions">
            {isEdit && (
              <Button variant="danger" icon="trash" onClick={() => setConfirmDelete(true)}>
                {t('profile.delete')}
              </Button>
            )}
            <Button icon="check" onClick={save} disabled={saving}>
              {saving ? t('profile.saving') : t('profile.save')}
            </Button>
          </div>
        </section>
      </main>

      <footer className="keyboard-area">
        {numericActive ? <NumericKeypad onKey={handleKey} compact /> : <VirtualKeyboard onKey={handleKey} />}
      </footer>

      {confirmDelete && (
        <ConfirmDialog
          message={t('profile.deleteConfirm', { name: values.name })}
          confirmLabel={t('profile.delete')}
          onConfirm={remove}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </div>
  );
}
