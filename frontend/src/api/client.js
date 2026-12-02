/**
 * Client HTTP générique.
 * Toute réponse en erreur est transformée en exception portant le
 * message (français) et le code d'erreur renvoyés par le backend.
 * L'interface traduit le code dans la langue choisie (voir ErrorMessage).
 */

export class ApiError extends Error {
  constructor(message, status, code, params = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.params = params;
  }
}

export async function request(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Serveur de la borne injoignable.', 0, 'NETWORK');
  }

  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(data.error ?? `Erreur ${response.status}`, response.status, data.code, data.params);
  }
  return data;
}
