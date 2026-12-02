/**
 * Signature de la marque EMIS (produit exclusif).
 *
 * Pour utiliser le logo officiel : placer le fichier dans
 * frontend/public/emis-logo.svg (ou .png) puis remplacer le texte
 * ci-dessous par <img src="/emis-logo.svg" alt="EMIS" className="emis-mark__logo" />.
 *

 * Signature discrète en bas de l'accueil.
 */
export function EmisMark() {
  return (
    <p className="emis-signature">
      <span className="emis-signature__name" dir="ltr">
        EMIS
      </span>
    </p>
  );
}
