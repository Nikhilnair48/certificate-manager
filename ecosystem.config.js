module.exports = {
  apps: [
    // Identity (4000)
    {
      name: "identity",
      cwd: "/srv/sandrit",
      script: "npm",
      args: ["--workspace", "services/identity-service", "run", "dev"],
      env: { HOST: "127.0.0.1", PORT: "4000" },
      autorestart: true, min_uptime: "5s", restart_delay: 2000
    },
    // User (4001)
    {
      name: "user",
      cwd: "/srv/sandrit",
      script: "npm",
      args: ["--workspace", "services/user-service", "run", "dev"],
      env: { HOST: "127.0.0.1", PORT: "4001" },
      autorestart: true, min_uptime: "5s", restart_delay: 2000
    },
    // Organization (4002)
    {
      name: "organization",
      cwd: "/srv/sandrit",
      script: "npm",
      args: ["--workspace", "services/organization-service", "run", "dev"],
      env: { HOST: "127.0.0.1", PORT: "4002" },
      autorestart: true, min_uptime: "5s", restart_delay: 2000
    },
    // Notification (4003)
    {
      name: "notification",
      cwd: "/srv/sandrit",
      script: "npm",
      args: ["--workspace", "services/notification-service", "run", "dev"],
      env: { HOST: "127.0.0.1", PORT: "4003" },
      autorestart: true, min_uptime: "5s", restart_delay: 2000
    },
    // API Gateway (4004)
    {
      name: "gateway",
      cwd: "/srv/sandrit",
      script: "npm",
      args: ["--workspace", "services/api-gateway", "run", "dev"],
      env: { HOST: "127.0.0.1", PORT: "4004" },
      autorestart: true, min_uptime: "5s", restart_delay: 2000
    },
    // IAM (4005)
    {
      name: "iam",
      cwd: "/srv/sandrit",
      script: "npm",
      args: ["--workspace", "services/iam-service", "run", "dev"],
      env: {
        HOST: "127.0.0.1",
        PORT: "4005",
        LOG_LEVEL: "info",
        SERVICE_KEY: "dev-service-key",
        PG_HOST: "localhost",
        PG_PORT: "5432",
        PG_USER: "app",
        PG_PASSWORD: "app",
        PG_DATABASE: "iot_cert_mgr",
        PG_SSL: "false",
        PG_POOL_MIN: "0",
        PG_POOL_MAX: "10",
        REDIS_URL: "redis://localhost:6379",
        ACL_CACHE_TTL_SECS: "300",
        ACL_CACHE_PREFIX: "iam:acl:",
        IAM_SEED_DEFAULTS: "true"
      },
      autorestart: true, min_uptime: "5s", restart_delay: 2000
    },
    // PKI (4010)
    {
      name: "pki",
      cwd: "/srv/sandrit",
      script: "npm",
      args: ["--workspace", "services/pki-service", "run", "dev"],
      env: { HOST: "127.0.0.1", PORT: "4010" },
      autorestart: true, min_uptime: "5s", restart_delay: 2000
    },
    // Registrar (4011)
    {
      name: "registrar",
      cwd: "/srv/sandrit",
      script: "npm",
      args: ["--workspace", "services/registrar-service", "run", "dev"],
      env: { HOST: "127.0.0.1", PORT: "4011" },
      autorestart: true, min_uptime: "5s", restart_delay: 2000
    }
  ]
}
