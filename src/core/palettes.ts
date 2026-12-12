import { hexToRgb, type RGB } from './color';

export interface Palette {
  name: string;
  bg: string;     // deep base
  bg2: string;    // secondary base for gradients
  colors: string[]; // accents, ordered dark -> bright
  ink: string;    // preferred light ink
  dark: string;   // preferred dark ink / scrim
}

export const PALETTES: Palette[] = [
  { name: 'Aurora', bg: '#07131f', bg2: '#0d2a3a', colors: ['#1b5e7a', '#21a19a', '#7fe0b0', '#d9f7a6', '#f3fbe0'], ink: '#f4fff9', dark: '#061019' },
  { name: 'Sunset Strip', bg: '#1a0b1f', bg2: '#3b1236', colors: ['#6b1d4b', '#c2365a', '#f2694a', '#ffae5c', '#ffe3a3'], ink: '#fff6ea', dark: '#14070f' },
  { name: 'Lagoon', bg: '#031a26', bg2: '#06334a', colors: ['#0a4f6e', '#0f8bb0', '#2ec4d6', '#9ef0e8', '#fff7d6'], ink: '#f2fdff', dark: '#02121b' },
  { name: 'Ember', bg: '#120806', bg2: '#2a0f08', colors: ['#5c1a0b', '#a8320f', '#e8611a', '#ffa53a', '#ffe9a8'], ink: '#fff4e6', dark: '#0d0504' },
  { name: 'Orchid', bg: '#130a24', bg2: '#25124a', colors: ['#45227a', '#7a3fbf', '#c26de0', '#f2a6e6', '#fde6f7'], ink: '#fff5fd', dark: '#0c0618' },
  { name: 'Moss & Brass', bg: '#0e140c', bg2: '#1d2a17', colors: ['#2f4a26', '#5d7d3a', '#a9b45a', '#e0c56e', '#f7ecc4'], ink: '#fbf8ea', dark: '#0a0e08' },
  { name: 'Riso', bg: '#f4efe4', bg2: '#ebe2d0', colors: ['#1d3fbb', '#ff5c8a', '#ffb200', '#00a37a', '#222222'], ink: '#fffdf7', dark: '#16130f' },
  { name: 'Noir Neon', bg: '#08080c', bg2: '#16161f', colors: ['#2b2b3d', '#3d5afe', '#00e5ff', '#ff2e88', '#f5f5f7'], ink: '#ffffff', dark: '#050507' },
  { name: 'Citrus Pop', bg: '#14231a', bg2: '#1f3b26', colors: ['#2e7d32', '#9ccc3c', '#ffd60a', '#ff8a00', '#fff3c4'], ink: '#fffbea', dark: '#0b140e' },
  { name: 'Glacier', bg: '#e8f1f8', bg2: '#cfe2f0', colors: ['#16324f', '#2f6690', '#3a7ca5', '#81c3d7', '#ffffff'], ink: '#ffffff', dark: '#0d1f30' },
];

export interface PaletteRgb {
  name: string;
  bg: RGB; bg2: RGB; colors: RGB[]; ink: RGB; dark: RGB;
  css: Palette;
}

export function paletteRgb(i: number): PaletteRgb {
  const p = PALETTES[((i % PALETTES.length) + PALETTES.length) % PALETTES.length];
  return { name: p.name, bg: hexToRgb(p.bg), bg2: hexToRgb(p.bg2), colors: p.colors.map(hexToRgb), ink: hexToRgb(p.ink), dark: hexToRgb(p.dark), css: p };
}
