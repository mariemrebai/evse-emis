/**
 * Racine de composition (« composition root »).
 *
 * C'est le SEUL endroit qui choisit les implémentations concrètes et les
 * relie entre elles. Le reste du code reçoit ses dépendances en paramètre
 * (injection de dépendances), ce qui le rend testable et facile à modifier.
 */
import { join } from 'node:path';
import { ConfigRepository } from './config/configRepository.js';
import { ChargeCalculator } from './domain/chargeCalculator.js';
import { ChargingService } from './services/chargingService.js';
import { SettingsService } from './services/settingsService.js';
import { JsonProfileRepository } from './services/repositories/jsonProfileRepository.js';
import { LocalVehicleCatalog } from './services/repositories/localVehicleCatalog.js';
import { SimulatedCharger, SimulatedConsumptionMeter } from './services/hardware/simulated.js';
import { HttpClient } from './services/web/httpClient.js';
import { WebCache } from './services/web/webCache.js';
import { AutoDataSource } from './services/web/autoDataSource.js';
import { WikipediaSource } from './services/web/wikipediaSource.js';
import { WebVehicleFinder } from './services/web/webVehicleFinder.js';
import { SessionService } from './services/sessionService.js';
import { MonitoredConsumptionMeter, SimulatedStationMonitor, StationMonitor } from './services/stationMonitor.js';

/** Wikipédia demande aux robots de s'identifier (politique User-Agent de Wikimedia). */
const WIKIPEDIA_USER_AGENT = 'EVSE-Kiosk/1.0 (borne de recharge ; recherche de fiches techniques vehicule) node-fetch';

/**
 * Crée le matériel réel ou simulé selon config.mode.
 * En mode "hardware", la STM32 et les deux MFM partagent un seul bus RS485 :
 * le StationMonitor l'interroge en continu et tout le reste lit son cache.
 */
async function createHardware(config, logger) {
  if (config.mode === 'hardware') {
    // Import dynamique : les modules série ne sont chargés qu'en mode matériel.
    const { ModbusBus } = await import('./services/hardware/modbusBus.js');
    const { Stm32ModbusCharger } = await import('./services/hardware/stm32ModbusCharger.js');
    // Délai d'attente propre à un esclave (facultatif) : stm32.timeoutMs, meters[].timeoutMs
    const slaveTimeoutsMs = {};
    for (const device of [config.stm32, ...config.meters]) {
      if (device.timeoutMs) slaveTimeoutsMs[device.slaveId] = device.timeoutMs;
    }
    const bus = new ModbusBus(config.rs485, { slaveTimeoutsMs });
    const charger = new Stm32ModbusCharger(bus, config.stm32, logger);
    const monitor = new StationMonitor({ bus, charger, meters: config.meters, settings: config.monitor, logger });
    logger.info(`Mode MATÉRIEL : bus RS485 ${config.rs485.path}`);
    return { meter: new MonitoredConsumptionMeter(monitor), charger, monitor };
  }
  logger.warn('Mode SIMULATION : aucune communication avec les MFM ni la STM32.');
  const charger = new SimulatedCharger(logger);
  const meter = new SimulatedConsumptionMeter(config.meters, charger);
  return { meter, charger, monitor: new SimulatedStationMonitor(meter) };
}

/**
 * Construit tous les services de l'application.
 * @param {string} dataDir dossier contenant config.json, profiles.json, vehicles.json
 */
export async function createContainer(dataDir, logger = console) {
  const configRepository = new ConfigRepository(join(dataDir, 'config.json'));
  const config = await configRepository.load();

  const profiles = new JsonProfileRepository(join(dataDir, 'profiles.json'));
  const vehicles = new LocalVehicleCatalog(join(dataDir, 'vehicles.json'), join(dataDir, 'vehicles-web.json'));

  // Recherche véhicule sur Internet (résultats mémorisés dans le catalogue local)
  const http = new HttpClient();
  const webCache = new WebCache(join(dataDir, 'web-cache.json'));
  const webFinder = new WebVehicleFinder({
    specsSource: new AutoDataSource(http, webCache),
    chargerSource: new WikipediaSource(new HttpClient({ userAgent: WIKIPEDIA_USER_AGENT }), webCache),
    catalog: vehicles,
    cache: webCache,
    logger,
  });
  const { meter, charger, monitor } = await createHardware(config, logger);
  monitor.start();

  // Horloge de la session : accélérée en simulation pour voir la recharge avancer
  const factor = config.mode === 'simulation' ? (config.simulation?.timeFactor ?? 1) : 1;
  const t0 = Date.now();
  const sessions = new SessionService({
    meter,
    charger,
    grid: config.grid,
    chargerSettings: config.charger,
    filePath: join(dataDir, 'session.json'),
    clock: () => t0 + (Date.now() - t0) * factor,
    monitor,
    logger,
    mobilePublicUrl: config.mobile?.publicUrl ?? '',
  });
  await sessions.init();

  const calculator = new ChargeCalculator(config.grid, config.charger);
  const charging = new ChargingService({
    sessions,
    profiles,
    meter,
    charger,
    calculator,
    chargerSettings: config.charger,
    monitor,
    logger,
  });
  const settings = new SettingsService(config, configRepository);

  return { config, profiles, vehicles, webFinder, sessions, charging, settings, monitor };
}
