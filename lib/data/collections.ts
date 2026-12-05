export interface Collection {
    id: number | string;
    title: string;
    subtitle: string;
    image: string;
    backgroundColor?: string | null;
    slug?: string;
    imageFit?: "contain" | "cover";
  }

  export const collectionPhotography = {
    heritage: "/images/shop/rugs/zr-009-lifestyle-s1-810.webp",
    contemporary: "/images/shop/rugs/zr-014-lifestyle-s1-1109.webp",
    handTufted: "/images/shop/rugs/zr-031-detail-s1-1080.webp",
    bespoke: "/images/shop/rugs/zr-042-lifestyle-s1-921.webp",
  } as const;

  export const collections: Collection[] = [
    {
      id: 1,
      title: "Heritage",
      slug: "heritage",
      subtitle:
        "Timeless Persian-inspired hand-knotted masterpieces.",
      image: collectionPhotography.heritage,
      imageFit: "cover",
    },
    {
      id: 2,
      title: "Contemporary",
      slug: "contemporary",
      subtitle:
        "Modern minimalism woven by master artisans.",
      image: collectionPhotography.contemporary,
      imageFit: "cover",
    },
    {
      id: 3,
      title: "Bespoke",
      slug: "bespoke",
      subtitle:
        "Custom rugs created exclusively for luxury interiors.",
      image: collectionPhotography.bespoke,
      imageFit: "cover",
    },
  ];
