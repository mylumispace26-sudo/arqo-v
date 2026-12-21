import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // كل نشر له معرّف: الصفحات المفتوحة من نسخة قديمة تُعاد تحميلها تلقائيًا عند أول طلب، فلا تبقى على كود قديم
  deploymentId: process.env.VERCEL_DEPLOYMENT_ID,
  // Chromium وpuppeteer يحتاجان ملفات تشغيل تُحمَّل من المجلد نفسه، فلا تُدمج في الحزمة (لتوليد PDF لعروض الأسعار)
  serverExternalPackages: ["@sparticuz/chromium", "puppeteer-core"],
  // ملفات المتصفح (bin) لازم تنضم لنسخة راوت PDF على Vercel، وإلا لا يشتغل التوليد
  outputFileTracingIncludes: {
    "/quotes/\\[id\\]/pdf": ["./node_modules/@sparticuz/chromium/bin/**/*"],
  },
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
