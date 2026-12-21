import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // Rider delivery proof uploads (up to 4 photos × 5 MB) and payment proofs
    // travel through Server Actions. Keep in sync with Nginx client_max_body_size.
    serverActions: {
      bodySizeLimit: "25mb",
    },
  },
  async redirects() {
    return [
      // D-45: operational routes live only in the staff portal; old back-office
      // URLs redirect to the canonical staff routes.
      { source: "/admin/orders", destination: "/staff/orders", permanent: false },
      { source: "/admin/orders/new", destination: "/staff/orders/new", permanent: false },
      { source: "/admin/orders/:id", destination: "/staff/orders/:id", permanent: false },
      { source: "/admin/payments", destination: "/staff/payments", permanent: false },
      { source: "/admin/pos", destination: "/staff/sale", permanent: false },
      { source: "/pay/:token", destination: "/t/:token#pay", permanent: false },
    ];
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
