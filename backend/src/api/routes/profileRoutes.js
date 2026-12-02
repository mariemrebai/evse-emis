/**
 * Routes des profils utilisateurs.
 *
 *   GET    /api/profiles       liste des profils
 *   GET    /api/profiles/:id   un profil
 *   POST   /api/profiles       création  (body : {name, vehicle})
 *   PUT    /api/profiles/:id   modification
 *   DELETE /api/profiles/:id   suppression
 */
import { Router } from 'express';
import { createUserProfile } from '../../domain/models.js';
import { NotFoundError } from '../../domain/errors.js';

export function profileRoutes(profiles) {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.json(await profiles.list());
  });

  router.get('/:id', async (req, res) => {
    const profile = await profiles.get(req.params.id);
    if (!profile) throw new NotFoundError('Profil introuvable.', 'PROFILE_NOT_FOUND');
    res.json(profile);
  });

  router.post('/', async (req, res) => {
    const profile = createUserProfile(req.body);
    await profiles.save(profile);
    res.status(201).json(profile);
  });

  router.put('/:id', async (req, res) => {
    if (!(await profiles.get(req.params.id))) throw new NotFoundError('Profil introuvable.', 'PROFILE_NOT_FOUND');
    const profile = createUserProfile(req.body, req.params.id);
    await profiles.save(profile);
    res.json(profile);
  });

  router.delete('/:id', async (req, res) => {
    if (!(await profiles.delete(req.params.id))) throw new NotFoundError('Profil introuvable.', 'PROFILE_NOT_FOUND');
    res.status(204).end();
  });

  return router;
}
