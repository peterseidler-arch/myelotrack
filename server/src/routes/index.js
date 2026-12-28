import { Router } from 'express';
import * as symptoms from '../controllers/symptoms.js';
import * as medications from '../controllers/medications.js';
import * as labs from '../controllers/labs.js';
import * as pallor from '../controllers/pallor.js';
import * as integrations from '../controllers/integrations.js';
import * as auth from '../controllers/auth.js';
import * as account from '../controllers/account.js';
import * as password from '../controllers/password.js';
import * as reports from '../controllers/reports.js';
import * as ask from '../controllers/ask.js';
import { requireAuth } from '../middleware/auth.js';

/** Mount the v1 API surface (see docs/architecture.md). */
export function apiRouter() {
  const r = Router();

  // --- Auth (public: this is how you sign in) ---
  r.get('/auth/me', auth.me);
  r.post('/auth/logout', auth.logout);
  r.get('/auth/registration/options', auth.registrationOptions);
  r.post('/auth/registration/verify', auth.registrationVerify);
  r.get('/auth/authentication/options', auth.authenticationOptions);
  r.post('/auth/authentication/verify', auth.authenticationVerify);
  r.post('/auth/password/signup', password.signup);
  r.post('/auth/password/login', password.login);
  r.post('/auth/password/reset', password.reset);
  r.post('/auth/password/forgot', password.forgot);

  // Everything below requires a session when AUTH_REQUIRED=true (no-op otherwise).
  r.use(requireAuth);

  // Add or change the signed-in account's email + password.
  r.put('/auth/password', password.setPassword);

  r.get('/symptoms', symptoms.list);
  r.post('/symptoms', symptoms.create);

  r.get('/medications', medications.list);
  r.post('/medications', medications.create);
  r.post('/medications/import', medications.importList);
  r.get('/medications/doses', medications.listDoses);
  r.get('/medications/history', medications.history);
  r.put('/medications/:id/doses', medications.putDose);
  r.delete('/medications/:id/doses', medications.clearDose);
  r.patch('/medications/:id', medications.update);
  r.post('/medications/:id/doses', medications.logDose);

  r.get('/reports', reports.list);
  r.post('/reports', reports.create);

  r.get('/labs/analytes', labs.analytes);
  r.get('/labs', labs.list);
  r.post('/labs/import', labs.importResults);

  r.get('/ask/status', ask.status);
  r.post('/ask', ask.ask);

  r.get('/pallor', pallor.list);
  r.post('/pallor', pallor.uploadImage, pallor.create);
  r.get('/pallor/:id/image', pallor.image);

  r.get('/integrations/status', integrations.status);
  r.get('/integrations/:source/connect', integrations.connect);
  r.get('/integrations/:source/callback', integrations.callback);
  r.post('/integrations/:source/sync', integrations.sync);

  // Account: export everything, erase the health data, or close the account.
  r.get('/account/export', account.exportData);
  r.delete('/account/data', account.deleteData);
  r.delete('/account', account.deleteAccount);

  return r;
}
