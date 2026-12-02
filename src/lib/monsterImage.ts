import { useCampaign } from '../store';
import { saveTokenImage } from './assets';

// Tokens of this monster (on every scene) that have their own picture.
export function ownPictureCount(monsterId: string) {
  return useCampaign.getState().scenes.reduce((n, s) => n + s.tokens.filter(t => t.monsterId === monsterId && t.image).length, 0);
}

// Sets (or clears) the picture every copy of a monster uses, on every map. Tokens with their own
// picture keep it unless replaceOwn is set.
export function setMonsterImage(monsterId: string, image: string | undefined, replaceOwn = false) {
  const st = useCampaign.getState();
  st.set(d => {
    const m = (d.monsterImages ??= {});
    if (image) m[monsterId] = image; else delete m[monsterId];
    if (replaceOwn) for (const s of d.scenes) for (const t of s.tokens) if (t.monsterId === monsterId && t.image) t.image = undefined;
  });
}

// Upload flow: save the file, then ask whether tokens with their own picture should switch too.
export async function uploadMonsterImage(monsterId: string, name: string, f: File) {
  const image = await saveTokenImage(f);
  const own = ownPictureCount(monsterId);
  const replaceOwn = own > 0 && confirm(`${own} ${name} token${own > 1 ? 's have their' : ' has its'} own picture. Switch ${own > 1 ? 'them' : 'it'} to this one too?\n\nOK: every ${name} uses the new picture. Cancel: those keep their own.`);
  setMonsterImage(monsterId, image, replaceOwn);
  return image;
}
