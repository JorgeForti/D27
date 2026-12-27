/**
 * Genera los recursos estáticos de Dinamic OS:
 *  - Iconos PNG de la PWA (estándar, maskable y apple-touch-icon)
 *  - Marca vetorial (brand.svg / favicon.svg)
 *  - Fondos de escritorio abstractos en JPEG a partir de SVG
 *
 * Uso: npm run assets
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const iconsDir = path.join(root, 'frontend/public/assets/icons');
const wallpapersDir = path.join(root, 'frontend/public/assets/wallpapers');
const wallpaperSrcDir = path.join(__dirname, 'assets/wallpapers');

await Promise.all([
  mkdir(iconsDir, { recursive: true }),
  mkdir(wallpapersDir, { recursive: true }),
  mkdir(wallpaperSrcDir, { recursive: true }),
]);

/* ───────────────────────────── Marca ───────────────────────────── */

const BRAND_ART = `
  <g filter="url(#winShadow)">
    <rect x="108" y="140" width="238" height="180" rx="34" fill="#ffffff" fill-opacity=".2"/>
    <rect x="108" y="140" width="238" height="180" rx="34" fill="none" stroke="#ffffff" stroke-opacity=".42" stroke-width="2"/>
    <rect x="166" y="192" width="240" height="186" rx="36" fill="#fbfbff"/>
    <circle cx="200" cy="226" r="7.5" fill="#ff5f57"/>
    <circle cx="223" cy="226" r="7.5" fill="#febc2e"/>
    <circle cx="246" cy="226" r="7.5" fill="#28c840"/>
    <rect x="194" y="258" width="88" height="86" rx="22" fill="url(#tileA)"/>
    <rect x="290" y="258" width="88" height="86" rx="22" fill="url(#tileB)"/>
    <path d="M238 282l6.2 12.8 12.8 6.2-12.8 6.2-6.2 12.8-6.2-12.8-12.8-6.2 12.8-6.2z" fill="#ffffff" fill-opacity=".95"/>
    <rect x="311" y="286" width="46" height="7" rx="3.5" fill="#ffffff" fill-opacity=".92"/>
    <rect x="311" y="301" width="32" height="7" rx="3.5" fill="#ffffff" fill-opacity=".68"/>
    <rect x="311" y="316" width="40" height="7" rx="3.5" fill="#ffffff" fill-opacity=".5"/>
  </g>
  <g filter="url(#orbShadow)">
    <circle cx="408" cy="158" r="29" fill="url(#orb)"/>
    <path d="M396 158h24M408 146v24" stroke="#ffffff" stroke-width="5" stroke-linecap="round"/>
  </g>`;

const BRAND_DEFS = `
  <defs>
    <linearGradient id="bg" x1="56" y1="28" x2="456" y2="492" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#4c8dff"/>
      <stop offset=".46" stop-color="#6a5bfb"/>
      <stop offset="1" stop-color="#c43cf1"/>
    </linearGradient>
    <radialGradient id="glowA" cx=".5" cy=".5" r=".5">
      <stop offset="0" stop-color="#9fd0ff" stop-opacity=".85"/>
      <stop offset="1" stop-color="#9fd0ff" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glowB" cx=".5" cy=".5" r=".5">
      <stop offset="0" stop-color="#ff6aa8" stop-opacity=".8"/>
      <stop offset="1" stop-color="#ff6aa8" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="tileA" x1="194" y1="258" x2="282" y2="344" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#42a5ff"/>
      <stop offset="1" stop-color="#2563eb"/>
    </linearGradient>
    <linearGradient id="tileB" x1="290" y1="258" x2="378" y2="344" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ff6b9d"/>
      <stop offset="1" stop-color="#8b5cf6"/>
    </linearGradient>
    <linearGradient id="orb" x1="384" y1="132" x2="432" y2="184" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ffd36e"/>
      <stop offset="1" stop-color="#ff7a4d"/>
    </linearGradient>
    <filter id="winShadow" x="50" y="90" width="430" height="360" filterUnits="userSpaceOnUse">
      <feDropShadow dx="0" dy="22" stdDeviation="20" flood-color="#190a55" flood-opacity=".38"/>
    </filter>
    <filter id="orbShadow" x="340" y="90" width="140" height="140" filterUnits="userSpaceOnUse">
      <feDropShadow dx="0" dy="10" stdDeviation="9" flood-color="#27085e" flood-opacity=".38"/>
    </filter>
    <clipPath id="squircle"><rect width="512" height="512" rx="116"/></clipPath>
  </defs>`;

const brandSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="Dinamic OS">
${BRAND_DEFS}
  <g clip-path="url(#squircle)">
    <rect width="512" height="512" fill="url(#bg)"/>
    <circle cx="92" cy="54" r="270" fill="url(#glowA)"/>
    <circle cx="486" cy="474" r="280" fill="url(#glowB)"/>
    <path d="M-30 430C110 340 220 470 350 392S560 300 560 300v260H-30z" fill="#ffffff" fill-opacity=".08"/>
    <path d="M-30 470C130 380 250 500 390 432S560 360 560 360v220H-30z" fill="#ffffff" fill-opacity=".07"/>
  </g>
  <rect x="1" y="1" width="510" height="510" rx="115" fill="none" stroke="#ffffff" stroke-opacity=".26" stroke-width="2"/>
${BRAND_ART}
</svg>
`;

const maskableSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
${BRAND_DEFS}
  <rect width="512" height="512" fill="url(#bg)"/>
  <circle cx="70" cy="40" r="290" fill="url(#glowA)"/>
  <circle cx="500" cy="490" r="300" fill="url(#glowB)"/>
  <g transform="translate(256 256) scale(.74) translate(-256 -256)">
    ${BRAND_ART}
  </g>
</svg>
`;

const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
${BRAND_DEFS}
  <g clip-path="url(#squircle)">
    <rect width="512" height="512" fill="url(#bg)"/>
    <circle cx="92" cy="54" r="270" fill="url(#glowA)"/>
    <circle cx="486" cy="474" r="280" fill="url(#glowB)"/>
  </g>
  <g transform="translate(256 262) scale(1.16) translate(-256 -262)">
    ${BRAND_ART}
  </g>
</svg>
`;

const systemIconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="Sistema">
  <defs>
    <linearGradient id="bg" x1="64" y1="32" x2="448" y2="480" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#fbfbfd"/>
      <stop offset=".55" stop-color="#dfe3ea"/>
      <stop offset="1" stop-color="#b3bac8"/>
    </linearGradient>
    <linearGradient id="gear" x1="190" y1="160" x2="330" y2="360" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#7d8798"/>
      <stop offset=".48" stop-color="#525b6c"/>
      <stop offset="1" stop-color="#2f3644"/>
    </linearGradient>
    <linearGradient id="inner" x1="210" y1="200" x2="310" y2="316" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="1" stop-color="#c9cfda"/>
    </linearGradient>
    <linearGradient id="shine" x1="256" y1="70" x2="256" y2="260" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#ffffff" stop-opacity=".85"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
    <filter id="gearShadow" x="80" y="70" width="352" height="372" filterUnits="userSpaceOnUse">
      <feDropShadow dx="0" dy="16" stdDeviation="15" flood-color="#1f2937" flood-opacity=".34"/>
    </filter>
    <clipPath id="clip"><rect x="16" y="16" width="480" height="480" rx="112"/></clipPath>
  </defs>
  <g clip-path="url(#clip)">
    <rect x="16" y="16" width="480" height="480" fill="url(#bg)"/>
    <ellipse cx="256" cy="88" rx="280" ry="160" fill="url(#shine)" opacity=".55"/>
    <path d="M16 390C120 350 180 430 300 402s170-40 196 0v94H16z" fill="#ffffff" opacity=".2"/>
  </g>
  <rect x="17" y="17" width="478" height="478" rx="111" fill="none" stroke="#ffffff" stroke-opacity=".75" stroke-width="2"/>
  <!-- El filtro va en coordenadas del lienzo (80..432) y el engranaje se traslada dentro;
       si el filtro y translate(256 256) comparten grupo, la región del filtro se desplaza
       y recorta casi todo el engranaje. -->
  <g filter="url(#gearShadow)">
    <g transform="translate(256 256)">
      <g fill="url(#gear)">
        <rect x="-34" y="-158" width="68" height="86" rx="24"/>
        <rect x="-34" y="-158" width="68" height="86" rx="24" transform="rotate(45)"/>
        <rect x="-34" y="-158" width="68" height="86" rx="24" transform="rotate(90)"/>
        <rect x="-34" y="-158" width="68" height="86" rx="24" transform="rotate(135)"/>
        <rect x="-34" y="-158" width="68" height="86" rx="24" transform="rotate(180)"/>
        <rect x="-34" y="-158" width="68" height="86" rx="24" transform="rotate(225)"/>
        <rect x="-34" y="-158" width="68" height="86" rx="24" transform="rotate(270)"/>
        <rect x="-34" y="-158" width="68" height="86" rx="24" transform="rotate(315)"/>
        <circle r="112"/>
      </g>
      <circle r="112" fill="none" stroke="#ffffff" stroke-opacity=".24" stroke-width="3"/>
      <circle r="72" fill="url(#inner)"/>
      <circle r="72" fill="none" stroke="#3a4252" stroke-opacity=".35" stroke-width="3"/>
      <circle r="43" fill="url(#gear)"/>
      <circle r="43" fill="none" stroke="#1f2937" stroke-opacity=".5" stroke-width="3"/>
    </g>
  </g>
</svg>
`;

await writeFile(path.join(iconsDir, 'brand.svg'), brandSvg);
await writeFile(path.join(iconsDir, 'favicon.svg'), faviconSvg);
await writeFile(path.join(iconsDir, 'app-sistema.svg'), systemIconSvg);

const pngTargets = [
  { svg: brandSvg, size: 192, file: 'icon-192.png' },
  { svg: brandSvg, size: 512, file: 'icon-512.png' },
  { svg: maskableSvg, size: 192, file: 'icon-maskable-192.png' },
  { svg: maskableSvg, size: 512, file: 'icon-maskable-512.png' },
  { svg: maskableSvg, size: 180, file: 'apple-touch-icon.png' },
  { svg: brandSvg, size: 64, file: 'favicon-64.png' },
];

for (const { svg, size, file } of pngTargets) {
  await sharp(Buffer.from(svg), { density: 300 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toFile(path.join(iconsDir, file));
}

/* ─────────────────────────── Fondos ─────────────────────────── */

const wallpaperSpecs = [
  {
    id: 'sonoma',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#07123d"/>
    <stop offset=".34" stop-color="#1d2fa0"/>
    <stop offset=".64" stop-color="#7b2bc7"/>
    <stop offset=".86" stop-color="#ef4e8f"/>
    <stop offset="1" stop-color="#ff8e5e"/>
  </linearGradient>
  <linearGradient id="r1" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#4fa8ff" stop-opacity="0"/>
    <stop offset=".25" stop-color="#57c4ff"/>
    <stop offset=".55" stop-color="#8a6bff"/>
    <stop offset=".8" stop-color="#ff5fa2"/>
    <stop offset="1" stop-color="#ffb35c" stop-opacity=".2"/>
  </linearGradient>
  <linearGradient id="r2" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#ffb15c" stop-opacity="0"/>
    <stop offset=".35" stop-color="#ff7b6b"/>
    <stop offset=".7" stop-color="#ff4fa3"/>
    <stop offset="1" stop-color="#b95cff" stop-opacity=".1"/>
  </linearGradient>
  <linearGradient id="r3" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#2f6bff" stop-opacity="0"/>
    <stop offset=".45" stop-color="#53b7ff"/>
    <stop offset=".8" stop-color="#9b7bff"/>
    <stop offset="1" stop-color="#ff8ac2" stop-opacity=".1"/>
  </linearGradient>
  <linearGradient id="vignette" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#050a2a" stop-opacity=".28"/>
    <stop offset=".35" stop-color="#050a2a" stop-opacity="0"/>
    <stop offset=".75" stop-color="#070518" stop-opacity=".12"/>
    <stop offset="1" stop-color="#060416" stop-opacity=".58"/>
  </linearGradient>
  <filter id="blurXL" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="150"/></filter>
  <filter id="blurL" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="80"/></filter>
  <filter id="blurS" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="16"/></filter>
  <filter id="blurXS" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="4"/></filter>
</defs>
<rect width="1920" height="1080" fill="url(#bg)"/>
<g filter="url(#blurXL)">
  <ellipse cx="230" cy="170" rx="760" ry="520" fill="#ff9a4d" opacity=".62"/>
  <ellipse cx="1730" cy="930" rx="820" ry="620" fill="#ff3d86" opacity=".62"/>
  <ellipse cx="1010" cy="540" rx="620" ry="330" fill="#5f7dff" opacity=".55"/>
  <ellipse cx="1500" cy="80" rx="520" ry="260" fill="#ffd36e" opacity=".38"/>
  <ellipse cx="520" cy="860" rx="560" ry="330" fill="#2d6dff" opacity=".55"/>
</g>
<g filter="url(#blurS)">
  <path d="M-140 760C250 470 580 930 1010 650S1590 250 2060 460" fill="none" stroke="url(#r1)" stroke-width="190" stroke-linecap="round" opacity=".7"/>
  <path d="M-160 400C260 610 560 260 980 420S1580 760 2080 600" fill="none" stroke="url(#r2)" stroke-width="130" stroke-linecap="round" opacity=".55"/>
  <path d="M-120 980C340 840 620 1060 1060 900S1700 720 2060 850" fill="none" stroke="url(#r3)" stroke-width="120" stroke-linecap="round" opacity=".58"/>
</g>
<g filter="url(#blurXS)">
  <path d="M-100 752C260 480 590 900 1010 640S1590 268 2040 460" fill="none" stroke="url(#r1)" stroke-width="16" stroke-linecap="round" opacity=".55"/>
  <path d="M-100 430C270 610 560 290 960 430S1570 750 2040 610" fill="none" stroke="url(#r2)" stroke-width="9" stroke-linecap="round" opacity=".42"/>
  <path d="M120 1040C450 920 700 1010 1040 890S1630 770 1990 860" fill="none" stroke="#ffd9ec" stroke-width="6" stroke-linecap="round" opacity=".3"/>
</g>
<rect width="1920" height="1080" fill="url(#vignette)"/>
</svg>`,
  },
  {
    id: 'amanecer',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#ffe9d8"/>
    <stop offset=".28" stop-color="#ffc9c0"/>
    <stop offset=".55" stop-color="#d7b4ff"/>
    <stop offset=".8" stop-color="#9db8ff"/>
    <stop offset="1" stop-color="#79d5f2"/>
  </linearGradient>
  <linearGradient id="r1" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#ffb36b" stop-opacity="0"/>
    <stop offset=".3" stop-color="#ff9e7a"/>
    <stop offset=".62" stop-color="#ff7ba8"/>
    <stop offset="1" stop-color="#b28cff" stop-opacity=".15"/>
  </linearGradient>
  <linearGradient id="r2" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#ffd7a1" stop-opacity="0"/>
    <stop offset=".38" stop-color="#ffb691"/>
    <stop offset=".72" stop-color="#ff98c4"/>
    <stop offset="1" stop-color="#92b8ff" stop-opacity=".12"/>
  </linearGradient>
  <linearGradient id="r3" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#a7b9ff" stop-opacity="0"/>
    <stop offset=".5" stop-color="#8bb8ff"/>
    <stop offset=".82" stop-color="#8fe1f5"/>
    <stop offset="1" stop-color="#c8f4ff" stop-opacity=".1"/>
  </linearGradient>
  <radialGradient id="sun" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#fff9e8"/>
    <stop offset=".35" stop-color="#ffe2ae" stop-opacity=".9"/>
    <stop offset="1" stop-color="#ffd08a" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="vignette" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffffff" stop-opacity=".16"/>
    <stop offset=".55" stop-color="#ffffff" stop-opacity="0"/>
    <stop offset="1" stop-color="#2a1b5e" stop-opacity=".42"/>
  </linearGradient>
  <filter id="blurXL" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="150"/></filter>
  <filter id="blurS" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="18"/></filter>
  <filter id="blurXS" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="4"/></filter>
</defs>
<rect width="1920" height="1080" fill="url(#bg)"/>
<g filter="url(#blurXL)">
  <ellipse cx="1450" cy="210" rx="640" ry="460" fill="#fff4d6" opacity=".85"/>
  <ellipse cx="260" cy="300" rx="640" ry="440" fill="#ff9f74" opacity=".58"/>
  <ellipse cx="1180" cy="880" rx="820" ry="500" fill="#b685ff" opacity=".55"/>
  <ellipse cx="1780" cy="920" rx="580" ry="440" fill="#6fd2ff" opacity=".58"/>
  <ellipse cx="620" cy="1020" rx="620" ry="360" fill="#ff8aa8" opacity=".45"/>
</g>
<circle cx="1420" cy="216" r="250" fill="url(#sun)" opacity=".85"/>
<g filter="url(#blurS)">
  <path d="M-140 810C270 560 620 950 1030 700S1610 380 2070 540" fill="none" stroke="url(#r1)" stroke-width="160" stroke-linecap="round" opacity=".58"/>
  <path d="M-150 460C280 640 590 320 1010 470S1580 720 2070 560" fill="none" stroke="url(#r2)" stroke-width="120" stroke-linecap="round" opacity=".55"/>
  <path d="M-120 1010C350 900 640 1040 1080 910S1700 790 2050 880" fill="none" stroke="url(#r3)" stroke-width="140" stroke-linecap="round" opacity=".55"/>
</g>
<g filter="url(#blurXS)">
  <path d="M-100 790C280 560 620 920 1030 690S1610 398 2040 540" fill="none" stroke="url(#r1)" stroke-width="10" stroke-linecap="round" opacity=".55"/>
  <path d="M-100 476C280 640 590 348 990 476S1580 700 2040 572" fill="none" stroke="url(#r2)" stroke-width="7" stroke-linecap="round" opacity=".42"/>
  <path d="M140 1012C470 924 720 1012 1060 912S1650 810 1990 874" fill="none" stroke="#ffffff" stroke-width="8" stroke-linecap="round" opacity=".38"/>
</g>
<rect width="1920" height="1080" fill="url(#vignette)"/>
</svg>`,
  },
  {
    id: 'bosque',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#031c1c"/>
    <stop offset=".32" stop-color="#074237"/>
    <stop offset=".62" stop-color="#0f6b54"/>
    <stop offset=".85" stop-color="#3a9a62"/>
    <stop offset="1" stop-color="#b6d96a"/>
  </linearGradient>
  <linearGradient id="r1" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#22d3a5" stop-opacity="0"/>
    <stop offset=".3" stop-color="#2fe0b0"/>
    <stop offset=".65" stop-color="#a8e063"/>
    <stop offset="1" stop-color="#f4e879" stop-opacity=".15"/>
  </linearGradient>
  <linearGradient id="r2" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#0ea5a5" stop-opacity="0"/>
    <stop offset=".4" stop-color="#2bc4c9"/>
    <stop offset=".75" stop-color="#7fe3a1"/>
    <stop offset="1" stop-color="#e2f28a" stop-opacity=".1"/>
  </linearGradient>
  <linearGradient id="r3" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#0b6e5c" stop-opacity="0"/>
    <stop offset=".5" stop-color="#3fc79a"/>
    <stop offset=".85" stop-color="#d4ea6a"/>
    <stop offset="1" stop-color="#fff3a6" stop-opacity=".1"/>
  </linearGradient>
  <linearGradient id="vignette" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#021212" stop-opacity=".35"/>
    <stop offset=".4" stop-color="#021212" stop-opacity="0"/>
    <stop offset="1" stop-color="#01100d" stop-opacity=".6"/>
  </linearGradient>
  <filter id="blurXL" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="150"/></filter>
  <filter id="blurS" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="18"/></filter>
  <filter id="blurXS" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="4"/></filter>
</defs>
<rect width="1920" height="1080" fill="url(#bg)"/>
<g filter="url(#blurXL)">
  <ellipse cx="280" cy="170" rx="700" ry="460" fill="#3fe0b2" opacity=".42"/>
  <ellipse cx="1700" cy="880" rx="820" ry="600" fill="#d4ec62" opacity=".55"/>
  <ellipse cx="920" cy="520" rx="600" ry="340" fill="#0f8f8a" opacity=".55"/>
  <ellipse cx="1580" cy="120" rx="480" ry="250" fill="#fff08a" opacity=".26"/>
  <ellipse cx="480" cy="900" rx="620" ry="380" fill="#06604c" opacity=".7"/>
</g>
<g filter="url(#blurS)">
  <path d="M-140 770C250 500 580 930 1010 660S1590 300 2060 470" fill="none" stroke="url(#r1)" stroke-width="170" stroke-linecap="round" opacity=".62"/>
  <path d="M-150 420C270 630 580 290 990 430S1580 730 2070 580" fill="none" stroke="url(#r2)" stroke-width="120" stroke-linecap="round" opacity=".5"/>
  <path d="M-120 1000C360 890 640 1050 1080 910S1700 780 2060 870" fill="none" stroke="url(#r3)" stroke-width="135" stroke-linecap="round" opacity=".52"/>
</g>
<g filter="url(#blurXS)">
  <path d="M-100 760C270 520 590 910 1010 656S1580 320 2040 468" fill="none" stroke="url(#r1)" stroke-width="11" stroke-linecap="round" opacity=".55"/>
  <path d="M-100 440C280 620 580 320 970 440S1560 710 2040 590" fill="none" stroke="url(#r2)" stroke-width="7" stroke-linecap="round" opacity=".42"/>
  <path d="M120 1008C450 918 720 1020 1060 908S1640 800 2000 868" fill="none" stroke="#f4ffd0" stroke-width="7" stroke-linecap="round" opacity=".35"/>
</g>
<rect width="1920" height="1080" fill="url(#vignette)"/>
</svg>`,
  },
  {
    id: 'oceano',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#020d2e"/>
    <stop offset=".3" stop-color="#062b72"/>
    <stop offset=".6" stop-color="#0b63b8"/>
    <stop offset=".84" stop-color="#16b6d9"/>
    <stop offset="1" stop-color="#9af3e6"/>
  </linearGradient>
  <linearGradient id="r1" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#2f7dff" stop-opacity="0"/>
    <stop offset=".3" stop-color="#38a6ff"/>
    <stop offset=".62" stop-color="#3fe0e8"/>
    <stop offset="1" stop-color="#c6fff2" stop-opacity=".15"/>
  </linearGradient>
  <linearGradient id="r2" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#3654ff" stop-opacity="0"/>
    <stop offset=".42" stop-color="#4f7dff"/>
    <stop offset=".76" stop-color="#38d4ff"/>
    <stop offset="1" stop-color="#a6f6ff" stop-opacity=".12"/>
  </linearGradient>
  <linearGradient id="r3" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#0f9fd8" stop-opacity="0"/>
    <stop offset=".5" stop-color="#2cd4e0"/>
    <stop offset=".85" stop-color="#b8fff0"/>
    <stop offset="1" stop-color="#eafffb" stop-opacity=".1"/>
  </linearGradient>
  <linearGradient id="vignette" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#010b24" stop-opacity=".4"/>
    <stop offset=".4" stop-color="#010b24" stop-opacity="0"/>
    <stop offset="1" stop-color="#01081c" stop-opacity=".64"/>
  </linearGradient>
  <filter id="blurXL" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="150"/></filter>
  <filter id="blurS" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="18"/></filter>
  <filter id="blurXS" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="4"/></filter>
</defs>
<rect width="1920" height="1080" fill="url(#bg)"/>
<g filter="url(#blurXL)">
  <ellipse cx="290" cy="180" rx="720" ry="470" fill="#2d8cff" opacity=".55"/>
  <ellipse cx="1700" cy="900" rx="830" ry="620" fill="#4fe9df" opacity=".6"/>
  <ellipse cx="960" cy="500" rx="650" ry="340" fill="#176dff" opacity=".56"/>
  <ellipse cx="1580" cy="100" rx="500" ry="250" fill="#b9f6ff" opacity=".36"/>
  <ellipse cx="520" cy="900" rx="600" ry="370" fill="#06459a" opacity=".7"/>
</g>
<g filter="url(#blurS)">
  <path d="M-140 750C250 480 580 910 1010 640S1590 280 2060 450" fill="none" stroke="url(#r1)" stroke-width="170" stroke-linecap="round" opacity=".62"/>
  <path d="M-150 410C270 630 580 280 990 420S1580 730 2070 580" fill="none" stroke="url(#r2)" stroke-width="125" stroke-linecap="round" opacity=".52"/>
  <path d="M-120 1000C360 880 640 1050 1080 910S1700 780 2060 870" fill="none" stroke="url(#r3)" stroke-width="135" stroke-linecap="round" opacity=".56"/>
</g>
<g filter="url(#blurXS)">
  <path d="M-100 746C270 500 590 892 1010 636S1580 298 2040 450" fill="none" stroke="url(#r1)" stroke-width="10" stroke-linecap="round" opacity=".58"/>
  <path d="M-100 430C280 620 580 310 970 430S1560 712 2040 590" fill="none" stroke="url(#r2)" stroke-width="7" stroke-linecap="round" opacity=".45"/>
  <path d="M120 1008C450 916 720 1020 1060 908S1640 800 2000 868" fill="none" stroke="#eafffb" stroke-width="8" stroke-linecap="round" opacity=".4"/>
</g>
<rect width="1920" height="1080" fill="url(#vignette)"/>
</svg>`,
  },
  {
    id: 'grafito',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#0a0d16"/>
    <stop offset=".35" stop-color="#1c2233"/>
    <stop offset=".65" stop-color="#3a4258"/>
    <stop offset=".86" stop-color="#7d879e"/>
    <stop offset="1" stop-color="#d6d9e4"/>
  </linearGradient>
  <linearGradient id="r1" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#5a6a8c" stop-opacity="0"/>
    <stop offset=".3" stop-color="#7f92b8"/>
    <stop offset=".65" stop-color="#cbd3e6"/>
    <stop offset="1" stop-color="#fff3e2" stop-opacity=".18"/>
  </linearGradient>
  <linearGradient id="r2" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#4b556e" stop-opacity="0"/>
    <stop offset=".4" stop-color="#8a93ab"/>
    <stop offset=".75" stop-color="#c6b9ae"/>
    <stop offset="1" stop-color="#f1e2d2" stop-opacity=".14"/>
  </linearGradient>
  <linearGradient id="r3" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#59657e" stop-opacity="0"/>
    <stop offset=".5" stop-color="#a3aec5"/>
    <stop offset=".85" stop-color="#ece9e3"/>
    <stop offset="1" stop-color="#ffffff" stop-opacity=".12"/>
  </linearGradient>
  <linearGradient id="vignette" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#060810" stop-opacity=".36"/>
    <stop offset=".4" stop-color="#060810" stop-opacity="0"/>
    <stop offset="1" stop-color="#05060c" stop-opacity=".62"/>
  </linearGradient>
  <filter id="blurXL" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="150"/></filter>
  <filter id="blurS" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="18"/></filter>
  <filter id="blurXS" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="4"/></filter>
</defs>
<rect width="1920" height="1080" fill="url(#bg)"/>
<g filter="url(#blurXL)">
  <ellipse cx="260" cy="160" rx="720" ry="460" fill="#7a8fb8" opacity=".46"/>
  <ellipse cx="1700" cy="900" rx="840" ry="620" fill="#d9d2cb" opacity=".55"/>
  <ellipse cx="960" cy="520" rx="620" ry="330" fill="#6d7a99" opacity=".45"/>
  <ellipse cx="1540" cy="110" rx="480" ry="250" fill="#f5e9db" opacity=".32"/>
  <ellipse cx="500" cy="910" rx="620" ry="380" fill="#2b3246" opacity=".7"/>
</g>
<g filter="url(#blurS)">
  <path d="M-140 780C250 510 580 930 1010 670S1590 320 2060 470" fill="none" stroke="url(#r1)" stroke-width="160" stroke-linecap="round" opacity=".55"/>
  <path d="M-150 420C270 630 580 290 990 430S1580 720 2070 580" fill="none" stroke="url(#r2)" stroke-width="115" stroke-linecap="round" opacity=".48"/>
  <path d="M-120 1000C360 890 640 1050 1080 920S1700 790 2060 870" fill="none" stroke="url(#r3)" stroke-width="130" stroke-linecap="round" opacity=".5"/>
</g>
<g filter="url(#blurXS)">
  <path d="M-100 770C270 520 590 910 1010 656S1580 320 2040 468" fill="none" stroke="url(#r1)" stroke-width="9" stroke-linecap="round" opacity=".5"/>
  <path d="M-100 440C280 620 580 320 970 440S1560 700 2040 590" fill="none" stroke="url(#r2)" stroke-width="6" stroke-linecap="round" opacity=".4"/>
  <path d="M120 1008C450 918 720 1020 1060 910S1640 810 2000 868" fill="none" stroke="#ffffff" stroke-width="7" stroke-linecap="round" opacity=".34"/>
</g>
<rect width="1920" height="1080" fill="url(#vignette)"/>
</svg>`,
  },
];

for (const { id, svg } of wallpaperSpecs) {
  await writeFile(path.join(wallpaperSrcDir, `${id}.svg`), svg);
  await sharp(Buffer.from(svg), { density: 96 })
    .resize(1920, 1080, { fit: 'cover' })
    .jpeg({ quality: 88, chromaSubsampling: '4:2:0', mozjpeg: true })
    .toFile(path.join(wallpapersDir, `${id}.jpg`));
}

console.log('✓ Iconos PWA, marca y fondos generados en frontend/public/assets');
