import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const target = process.env.TIDRAPPORT_PLUGIN_DIR;
if (!target) {
  console.error('Sätt TIDRAPPORT_PLUGIN_DIR till pluginmappen i ditt valv, till exempel');
  console.error('<valv>/.obsidian/plugins/tidrapport');
  process.exit(1);
}

mkdirSync(target, { recursive: true });
for (const file of ['main.js', 'manifest.json', 'styles.css']) {
  copyFileSync(file, join(target, file));
}
console.log(`Kopierade pluginet till ${target}`);
