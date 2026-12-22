import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: minimal2023Preset,
  // Icône provisoire, à remplacer par le logo définitif. L'image source doit rester dans public/ :
  // le plugin écrit les icônes au même emplacement relatif dans dist/.
  images: ['public/icon-placeholder.svg'],
});
