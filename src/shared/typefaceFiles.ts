import interRegular from '@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf?url';
import interBold from '@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf?url';
import loraRegular from '@expo-google-fonts/lora/400Regular/Lora_400Regular.ttf?url';
import loraBold from '@expo-google-fonts/lora/600SemiBold/Lora_600SemiBold.ttf?url';
import montserratRegular from '@expo-google-fonts/montserrat/400Regular/Montserrat_400Regular.ttf?url';
import montserratBold from '@expo-google-fonts/montserrat/600SemiBold/Montserrat_600SemiBold.ttf?url';
import openSansRegular from '@expo-google-fonts/open-sans/400Regular/OpenSans_400Regular.ttf?url';
import openSansBold from '@expo-google-fonts/open-sans/600SemiBold/OpenSans_600SemiBold.ttf?url';
import poppinsRegular from '@expo-google-fonts/poppins/400Regular/Poppins_400Regular.ttf?url';
import poppinsBold from '@expo-google-fonts/poppins/600SemiBold/Poppins_600SemiBold.ttf?url';
import ralewayRegular from '@expo-google-fonts/raleway/400Regular/Raleway_400Regular.ttf?url';
import ralewayBold from '@expo-google-fonts/raleway/600SemiBold/Raleway_600SemiBold.ttf?url';
import { useEffect, useState } from 'react';
import { typefaces, type TypefaceId } from './typefaces';

/** Regular and semibold: the two weights diagrams use, and the two a PDF embeds. */
const urls: Record<TypefaceId, readonly [regular: string, bold: string]> = {
  inter: [interRegular, interBold],
  'open-sans': [openSansRegular, openSansBold],
  montserrat: [montserratRegular, montserratBold],
  poppins: [poppinsRegular, poppinsBold],
  raleway: [ralewayRegular, ralewayBold],
  lora: [loraRegular, loraBold],
};

const WEIGHTS = ['400', '600'] as const;

/** The <style> in an exported HTML file that holds the workbook's font. */
export const EMBEDDED_FONT_ID = 'flowbook-font';

export interface FontFiles {
  regular: ArrayBuffer;
  bold: ArrayBuffer;
}

async function fetchFont(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Couldn’t load the font (${response.status}).`);
  return response.arrayBuffer();
}

const loaded = new Map<TypefaceId, Promise<FontFiles>>();

/** Fetch a typeface and make it available to the page. Each is fetched once per visit. */
export function loadTypeface(id: TypefaceId): Promise<FontFiles> {
  let files = loaded.get(id);
  if (!files) {
    files = (async () => {
      const [regular, bold] = await Promise.all([fetchFont(urls[id][0]), fetchFont(urls[id][1])]);
      const faces = [regular, bold].map(
        (data, i) => new FontFace(typefaces[id].family, data.slice(0), { weight: WEIGHTS[i] }),
      );
      for (const face of await Promise.all(faces.map((f) => f.load()))) document.fonts.add(face);
      return { regular, bold };
    })();
    loaded.set(id, files);
    // One that fails is tried again next time.
    files.catch(() => loaded.delete(id));
  }
  return files;
}

export function base64(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

const embeddedCss = () => document.getElementById(EMBEDDED_FONT_ID)?.textContent;

/** The typeface as CSS that holds the font itself, for files that must work on their own. */
export async function typefaceCss(id: TypefaceId): Promise<string> {
  // An exported HTML file can't fetch anything, but already carries its font.
  const embedded = embeddedCss();
  if (embedded) return embedded;
  const { regular, bold } = await loadTypeface(id);
  return [regular, bold]
    .map(
      (data, i) =>
        `@font-face{font-family:'${typefaces[id].family}';font-weight:${WEIGHTS[i]};` +
        `src:url(data:font/ttf;base64,${base64(data)}) format('truetype')}`,
    )
    .join('\n');
}

/** Longest to hold back a diagram for its font; after that it shows in a similar one. */
const WAIT_MS = 3000;

/**
 * Resolves once the typeface can be drawn, so steps are measured with it from the start.
 * Never fails: without the font, the diagram still shows.
 */
export async function typefaceReady(id: TypefaceId | undefined): Promise<void> {
  if (!id) return;
  const load = embeddedCss()
    ? Promise.all(WEIGHTS.map((w) => document.fonts.load(`${w} 16px '${typefaces[id].family}'`)))
    : loadTypeface(id);
  await Promise.race([
    load.catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, WAIT_MS)),
  ]);
}

/**
 * Whether to draw the workbook `key` yet: false only while the font it opens with loads. A font
 * picked later loads while the diagram stays on screen.
 */
export function useTypefaceReady(id: TypefaceId | undefined, key: string): boolean {
  const [readyFor, setReadyFor] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void typefaceReady(id).then(() => current && setReadyFor(key));
    return () => {
      current = false;
    };
  }, [id, key]);
  return !id || readyFor === key;
}
