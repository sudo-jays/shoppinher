import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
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
