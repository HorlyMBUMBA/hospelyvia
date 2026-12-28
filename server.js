// Production entry point for Hostinger's Express deployment.
import 'dotenv/config';
process.env.NODE_ENV='production';
// LiteSpeed loads this entry through require(); keep its ESM graph synchronous.
import('./dist-server/server/index.js').catch((error) => {
  console.error('Impossible de démarrer Hospelyvia :', error);
  process.exitCode = 1;
});
