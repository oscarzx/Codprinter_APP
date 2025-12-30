module.exports = {
  apps: [
    {
      name: "balanza-unificado",
      cwd: __dirname,
      script: "server-unificado.js",
      instances: 1,
      autorestart: true,
      watch: false,
      env: {
        NODE_ENV: "production"
      }
    }
  ]
};
