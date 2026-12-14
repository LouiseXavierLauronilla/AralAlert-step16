// What the server prints when it starts. In production mode the sign-in cookie is
// "secure", so the browser only keeps it over https; on plain http://localhost the
// sign-in page then says "The page is out of date". Say so up front.

export function startupMessage({ port, modelVersion, isProduction }) {
  const mode = isProduction ? 'production' : 'development';
  const lines = [
    `AralAlert listening on http://localhost:${port} (model v${modelVersion}, ${mode} mode)`,
  ];
  if (isProduction) {
    lines.push(
      'Production mode: sign-in only works over https (the Cloudflare tunnel link or Render). ' +
        'On plain http://localhost set NODE_ENV=development in .env and restart.',
    );
  }
  return lines;
}
