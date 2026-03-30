import { promises as fs } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

async function ensure(servicePath, fallbackPort) {
  const env = join(root, servicePath, '.env');
  const example = join(root, servicePath, '.env.example');
  try { await fs.access(env); return; } catch {}
  try {
    const content = await fs.readFile(example, 'utf8');
    await fs.writeFile(env, content, 'utf8');
    console.log(`created ${servicePath}/.env from .env.example`);
  } catch {
    const content = `PORT=${fallbackPort}\nLOG_LEVEL=info\n`;
    await fs.writeFile(env, content, 'utf8');
    console.log(`created ${servicePath}/.env (minimal)`);
  }
}

await ensure('services/identity-service', 4000);
await ensure('services/user-service', 4001);
await ensure('services/organization-service', 4002);
await ensure('services/notification-service', 4003);
await ensure('services/iam-service', 4005);
await ensure('services/api-gateway', 4004);
