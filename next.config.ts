import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Chromium وpuppeteer يحتاجان ملفات تشغيل تُحمَّل من المجلد نفسه، فلا تُدمج في الحزمة (لتوليد PDF لعروض الأسعار)
  serverExternalPackages: ["@sparticuz/chromium", "puppeteer-core"],
  partialPrefetching: true,
  experimental: {
    serverActions: {
      // أكبر صورة 5 ميغابايت (صور عروض الأسعار)، وأكبر ملف PDF للاستيراد 25 ميغابايت. الهامش يغطي غلاف multipart.
      bodySizeLimit: "26mb",
    },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
