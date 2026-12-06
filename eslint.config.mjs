import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const config = [
  ...nextVitals,
  ...nextTs,
  {
    ignores: [".next/**", "node_modules/**", "src/generated/**", ".data/**", "next-env.d.ts"],
  },
  {
    rules: {
      // Raw HTML injection is banned (stored-XSS defense, Architecture §22).
      "react/no-danger": "error",
      "@typescript-eslint/no-explicit-any": "error",
      "no-restricted-properties": [
        "error",
        { object: "prisma", property: "$queryRawUnsafe", message: "Use parameterized $queryRaw." },
        { object: "prisma", property: "$executeRawUnsafe", message: "Use parameterized $executeRaw." },
        { object: "tx", property: "$queryRawUnsafe", message: "Use parameterized $queryRaw." },
        { object: "tx", property: "$executeRawUnsafe", message: "Use parameterized $executeRaw." },
      ],
    },
  },
];

export default config;
