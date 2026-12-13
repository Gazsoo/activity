import { createActivityServer } from './app.js';
import { getLanUrls } from './network.js';

async function main() {
  const port = Number(process.env.PORT ?? 8080);
  const server = await createActivityServer({ port });

  const lanUrls = getLanUrls(server.port);
  console.log(`\n🎲 Activity Party Server elindult a ${server.port}-as porton!`);
  console.log(`   Szobakód: ${server.engine.getRoomCode()}`);
  console.log(`   TV nézet (helyi):    http://localhost:${server.port}/tv`);
  console.log(`   Mobil nézet (helyi): http://localhost:${server.port}/play`);
  if (lanUrls.length > 0) {
    console.log(`   LAN elérés (TV):     ${lanUrls[0]}/tv`);
    console.log(`   LAN elérés (Mobil):  ${lanUrls[0]}/play`);
  }
  console.log('');

  const shutdown = async () => {
    console.log('\nLeállítás...');
    await server.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Indítási hiba:', err);
  process.exit(1);
});
