// PM2 process definition for the VPS.
//
// PM2 rather than a bare `npm start`: the app has to come back up when
// the server reboots and when the process dies, and a shop owner is not
// going to SSH in to restart it. `pm2 startup` + `pm2 save` makes that
// survive a reboot.
//
// .cjs, not .js: package.json has no "type" field so .js is CommonJS
// anyway, but PM2 reads this file with require() and the explicit
// extension removes any doubt if "type": "module" is ever added.
module.exports = {
  apps: [
    {
      name: "stitchhub",
      // `npm start` → `next start`. Going through npm keeps one
      // definition of how the app starts, shared with local runs.
      script: "npm",
      args: "start",
      cwd: __dirname,

      // ONE instance, deliberately not cluster mode.
      //
      // Clustering would fork N copies behind PM2's load balancer, and
      // every one of them would open its own Prisma connection pool
      // against a Postgres on the same small box. For a single tailoring
      // shop's traffic that buys nothing and risks exhausting
      // max_connections. Scale this up only with a real reason.
      instances: 1,
      exec_mode: "fork",

      env: {
        NODE_ENV: "production",
        // next start's default. Nginx terminates TLS on 443 and proxies
        // here; this port is never exposed publicly (see
        // docs/DEPLOYMENT.md).
        PORT: 3000,
      },

      // Everything else — DATABASE_URL, SESSION_SECRET — comes from the
      // server's own .env, which Next.js loads itself. Secrets are
      // deliberately NOT listed here: this file is in git.

      // Restart on crash, but give up if it is crash-looping rather
      // than hammering Postgres with reconnects forever.
      autorestart: true,
      max_restarts: 10,
      min_uptime: "30s",

      // A Next.js server that climbs past this is leaking. Restarting
      // beats being OOM-killed by the kernel, which takes the process
      // down without PM2 noticing why.
      max_memory_restart: "600M",

      error_file: "./logs/pm2-error.log",
      out_file: "./logs/pm2-out.log",
      merge_logs: true,
      time: true,
    },
  ],
};
