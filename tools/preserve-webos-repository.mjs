import {readFile, mkdir, writeFile, copyFile} from 'node:fs/promises';
import {join} from 'node:path';

// Only retain the known repository files, never arbitrary URLs from the old manifest.
const [source, output, baseUrl] = process.argv.slice(2);
const base = new URL(baseUrl.replace(/\/$/, '') + '/');
if (base.protocol !== 'https:') throw Error('URL Pages non valido');
const repo = JSON.parse(await readFile(source, 'utf8'));
const expectedManifest = new URL('aniplayer/app.manifest.json', base).href;
const expectedIcon = new URL('aniplayer/icon.png', base).href;
if (!Array.isArray(repo.packages) || repo.packages.length !== 1 || repo.packages[0].id !== 'org.aniplayer.tv' || repo.packages[0].manifestUrl !== expectedManifest || repo.packages[0].iconUri !== expectedIcon) throw Error('Repository precedente non valido');
const response = await fetch(expectedManifest);
if (!response.ok) throw Error('Manifest precedente non disponibile');
const manifest = await response.json();
if (manifest.id !== 'org.aniplayer.tv' || manifest.iconUri !== expectedIcon || !/^\d+\.\d+\.\d+$/.test(manifest.version) || !/^https:\/\/github\.com\//.test(manifest.ipkUrl)) throw Error('Manifest precedente non valido');
await mkdir(join(output, 'aniplayer'), {recursive:true});
await writeFile(join(output, 'repo.json'), JSON.stringify(repo, null, 2) + '\n');
await writeFile(join(output, 'aniplayer', 'app.manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
await copyFile('src/assets/images/aniplayer-icon-512.png', join(output, 'aniplayer', 'icon.png'));
