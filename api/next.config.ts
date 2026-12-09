import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone", // imagen Docker mínima
  poweredByHeader: false,
  // Binario nativo + proceso hijo que busca junto a sus propios archivos: no se puede empaquetar.
  serverExternalPackages: ["@llamaindex/liteparse"],
};

export default config;
