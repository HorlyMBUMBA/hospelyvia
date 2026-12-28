// Production entry point for Hostinger's Express deployment.
import 'dotenv/config';
process.env.NODE_ENV='production';
await import('./dist-server/server/index.js');
