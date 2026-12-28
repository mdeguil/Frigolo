import { extname } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';

/** Sert l'app construite, rangée dans le dossier `root`. */
export function serveApp(root: string): Hono {
  const app = new Hono();

  // Les fichiers de assets/ portent une empreinte dans leur nom : leur contenu ne change jamais.
  // Les autres gardent leur nom d'une version à l'autre : le navigateur les revérifie.
  const files = serveStatic({
    root,
    onFound: (_path, context) => {
      const isHashed = context.req.path.startsWith('/assets/') && extname(context.req.path) !== '';
      context.header(
        'Cache-Control',
        isHashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      );
    },
  });
  const home = serveStatic({
    root,
    path: 'index.html',
    onFound: (_path, context) => context.header('Cache-Control', 'no-cache'),
  });

  app.get('*', files);
  // Une route de l'app, sans extension, rend la page d'accueil. Un fichier absent reste absent :
  // après une mise à jour, la page d'accueil ne doit pas passer pour un ancien script.
  app.get('*', (context, next) => (extname(context.req.path) ? next() : home(context, next)));

  return app;
}
