// .env configures NODE_ENV=development for the local API; don't let that pull
// React's development runtime into the production client bundle.
process.env.NODE_ENV = "production";

const { build } = await import("vite");
await build();
