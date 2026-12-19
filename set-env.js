// Generates src/environments/environment.ts for the production build from the build environment
// (Vercel project settings). Do not commit the generated file with real values: the committed copy is a
// placeholder. The values end up in the browser bundle, so they are visible to every visitor.
const fs = require("fs");

const url = process.env.TURSO_DATABASE_URL;
const token = process.env.TURSO_AUTH_TOKEN;
if (!url || !token) {
  console.error(
    "TURSO_DATABASE_URL and TURSO_AUTH_TOKEN must be set to build for production.",
  );
  process.exit(1);
}

const targetDir = "./src/environments";
fs.mkdirSync(targetDir, { recursive: true });

const envConfigFile = `export const environment = {
  production: true,
  tursoUrl: ${JSON.stringify(url)},
  tursoToken: ${JSON.stringify(token)},
};
`;

fs.writeFileSync(`${targetDir}/environment.ts`, envConfigFile);
console.log("Generated src/environments/environment.ts for the production build");
