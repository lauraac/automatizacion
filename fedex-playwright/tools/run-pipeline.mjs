import { spawn } from "child_process";

const ACCOUNT = (process.argv[2] || "U1").toUpperCase();

function run(cmd, args, env = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, {
      stdio: "inherit",
      shell: true,
      env: { ...process.env, ...env },
    });
    p.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(" ")} => ${code}`))
    );
  });
}

(async () => {
  // 0) SIEMPRE intentar login (silencioso; si FedEx pide captcha, fallará)
  await run("node", ["login-fedex-persistent.mjs", ACCOUNT], {
    // importante: no pausar en backend
    PAUSE_ON_LOGIN: "0",
  });

  // 1) Descargar excel
  await run("node", ["open-fedex.mjs", ACCOUNT], {
    PAUSE_ON_LOGIN: "0",
    PAUSE_AFTER_DOWNLOAD: "0",
  });

  // 2) Convertir a JSON/CSV (último xlsx)
  await run("node", ["tools/convert-latest-xlsx.mjs", ACCOUNT]);

  console.log(`✅ Pipeline completo para ${ACCOUNT}`);
})().catch((e) => {
  console.error("❌ Pipeline error:", e.message);
  process.exit(1);
});