/**
 * Generate evaluation fixture labels across 8 categories, ~40 products each.
 * Run: npx tsx eval/src/generate-fixture.ts
 */

import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ─── Seed-based PRNG (simple mulberry32) ────────────────────────────────────
function mulberry32(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul((a ^ (a >>> 15)) | 0, 1 | a);
    t = ((t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t) | 0;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = mulberry32(20251130);

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)];
}

function randInt(min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function randFloat(min: number, max: number, decimals = 1): number {
  return parseFloat((rng() * (max - min) + min).toFixed(decimals));
}

function randBool(prob = 0.5): boolean {
  return rng() < prob;
}

// ─── Brand pools ─────────────────────────────────────────────────────────────
const BRANDS = {
  cookware: [
    'Tefal',
    'Le Creuset',
    'All-Clad',
    'Cuisinart',
    'Lodge',
    'WMF',
    'Fissler',
    'Scanpan',
  ],
  headphones: [
    'Sony',
    'Bose',
    'Sennheiser',
    'Apple',
    'JBL',
    'Beats',
    'Audio-Technica',
    'Jabra',
  ],
  tv: [
    'LG',
    'Samsung',
    'Sony',
    'TCL',
    'Hisense',
    'Panasonic',
    'Philips',
    'Vizio',
  ],
  laptops: [
    'Apple',
    'Dell',
    'Lenovo',
    'HP',
    'ASUS',
    'Acer',
    'MSI',
    'Microsoft',
  ],
  smartphones: [
    'Apple',
    'Samsung',
    'Google',
    'OnePlus',
    'Xiaomi',
    'Sony',
    'Motorola',
    'Nokia',
  ],
  kitchen_appliances: [
    'KitchenAid',
    'Breville',
    'Ninja',
    'Instant',
    'Cuisinart',
    'DeLonghi',
    'Philips',
    'Braun',
  ],
  clothing: [
    'Nike',
    'Adidas',
    'Patagonia',
    'The North Face',
    'Uniqlo',
    "Levi's",
    'Columbia',
    'Lululemon',
  ],
  garden: [
    'Bosch',
    'Makita',
    'Stihl',
    'Husqvarna',
    'Greenworks',
    'WORX',
    'DeWalt',
    'Ryobi',
  ],
};

const STORES = ['amazon.co.uk', 'amazon.com'];

// ─── Product templates per category ──────────────────────────────────────────
// Each template defines a product shape and a list of criterion generators.

interface Criterion {
  label: string;
  attribute: string;
  type: 'number' | 'text' | 'boolean';
  operator: string;
  value: number | string | readonly string[] | boolean;
  unit?: string;
  importance: 'must' | 'nice';
  expected: 'yes' | 'no';
}

interface CategoryTemplate {
  category: string;
  namePrefixes: string[];
  nameSuffixes: string[];
  specs: { key: string; valueTemplate: () => string }[];
  bullets: string[];
  criteriaGenerators: () => Criterion[];
}

function genCookwareTemplates(): CategoryTemplate[] {
  const models = [
    {
      prefix: 'Non-Stick Frying Pan',
      specs: {
        diameter: [24, 28, 30],
        material: ['non-stick', 'ceramic'],
        coated: true,
        dishwasher_safe: true,
        weight: [0.6, 1.2],
      },
    },
    {
      prefix: 'Cast Iron Skillet',
      specs: {
        diameter: [20, 23, 26],
        material: ['cast iron'],
        coated: false,
        dishwasher_safe: false,
        weight: [2.0, 4.0],
      },
    },
    {
      prefix: 'Stainless Steel Saucepan',
      specs: {
        capacity: [1.5, 2, 2.5, 3],
        material: ['stainless steel'],
        coated: false,
        dishwasher_safe: true,
        weight: [0.5, 1.0],
      },
    },
    {
      prefix: 'Pressure Cooker',
      specs: {
        capacity: [5, 6, 8],
        material: ['stainless steel'],
        coated: false,
        dishwasher_safe: true,
        weight: [3.0, 5.0],
      },
    },
    {
      prefix: 'Wok',
      specs: {
        diameter: [28, 32, 36],
        material: ['carbon steel', 'stainless steel'],
        coated: false,
        dishwasher_safe: true,
        weight: [0.8, 1.5],
      },
    },
    {
      prefix: 'Stockpot',
      specs: {
        capacity: [6, 8, 10, 12],
        material: ['stainless steel'],
        coated: false,
        dishwasher_safe: true,
        weight: [1.5, 3.0],
      },
    },
    {
      prefix: 'Dutch Oven',
      specs: {
        capacity: [4, 5.5, 7],
        material: ['cast iron', 'enamel'],
        coated: true,
        dishwasher_safe: true,
        weight: [3.5, 6.0],
      },
    },
    {
      prefix: 'Baking Tray',
      specs: {
        diameter: [30, 35, 40],
        material: ['non-stick', 'silicone', 'stainless steel'],
        coated: true,
        dishwasher_safe: true,
        weight: [0.3, 0.8],
      },
    },
  ];

  return models.map((m) => ({
    category: 'cookware',
    namePrefixes: [m.prefix],
    nameSuffixes: [
      'Professional Series',
      'Classic Edition',
      'Premium Line',
      'Essential Collection',
      "Chef's Choice",
    ],
    specs: [
      { key: 'Brand', valueTemplate: () => pick(BRANDS.cookware) },
      { key: 'Material', valueTemplate: () => m.specs.material[0] as string },
      ...(m.specs.capacity
        ? [
            {
              key: 'Capacity',
              valueTemplate: () =>
                `${m.specs.capacity![randInt(0, m.specs.capacity!.length - 1)]} Litres`,
            },
          ]
        : []),
      ...(m.specs.diameter
        ? [
            {
              key: 'Diameter',
              valueTemplate: () =>
                `${m.specs.diameter![randInt(0, m.specs.diameter!.length - 1)]} cm`,
            },
          ]
        : []),
      ...(m.specs.weight
        ? [
            {
              key: 'Weight',
              valueTemplate: () =>
                `${randFloat(...(m.specs.weight as [number, number])).toFixed(1)} kg`,
            },
          ]
        : []),
      {
        key: 'Dishwasher Safe',
        valueTemplate: () => (m.specs.dishwasher_safe ? 'Yes' : 'No'),
      },
      {
        key: 'Oven Safe',
        valueTemplate: () =>
          m.specs.material[0] === 'cast iron' ||
          m.specs.material[0] === 'stainless steel'
            ? 'Yes'
            : 'No',
      },
    ],
    bullets: [
      `${m.specs.material[0]} construction`,
      ...(m.specs.capacity
        ? [`Available in ${m.specs.capacity.join(', ')}L sizes`]
        : []),
      ...(m.specs.diameter
        ? [
            `Sizes from ${m.specs.diameter[0]}cm to ${m.specs.diameter[m.specs.diameter.length - 1]}cm`,
          ]
        : []),
      m.specs.dishwasher_safe ? 'Dishwasher safe' : 'Hand wash only',
      'Even heat distribution',
    ],
    criteriaGenerators: () => {
      const criteria: Criterion[] = [];
      if (m.specs.capacity) {
        const vals = m.specs.capacity as number[];
        const mid = vals[Math.floor(vals.length / 2)];
        criteria.push({
          label: `Capacity >= ${mid}L`,
          attribute: 'capacity',
          type: 'number',
          operator: '>=',
          value: mid,
          unit: 'L',
          importance: 'must',
          expected: 'yes',
        });
        criteria.push({
          label: `Capacity > ${vals[vals.length - 1]}L`,
          attribute: 'capacity',
          type: 'number',
          operator: '>=',
          value: vals[vals.length - 1] + 2,
          unit: 'L',
          importance: 'nice',
          expected: 'no',
        });
      }
      if (m.specs.diameter) {
        const vals = m.specs.diameter as number[];
        criteria.push({
          label: `Diameter >= ${vals[0]}cm`,
          attribute: 'diameter',
          type: 'number',
          operator: '>=',
          value: vals[0],
          unit: 'cm',
          importance: 'must',
          expected: 'yes',
        });
        criteria.push({
          label: `Diameter <= ${vals[0] - 4}cm`,
          attribute: 'diameter',
          type: 'number',
          operator: '<=',
          value: vals[0] - 4,
          unit: 'cm',
          importance: 'nice',
          expected: 'no',
        });
      }
      criteria.push({
        label: 'Dishwasher Safe',
        attribute: 'dishwasher_safe',
        type: 'boolean',
        operator: '=',
        value: m.specs.dishwasher_safe,
        importance: 'nice',
        expected: m.specs.dishwasher_safe ? 'yes' : 'no',
      });
      criteria.push({
        label: 'Material Match',
        attribute: 'material',
        type: 'text',
        operator: 'in',
        value: m.specs.material,
        importance: 'must',
        expected: 'yes',
      });
      return criteria;
    },
  }));
}

function genHeadphonesTemplates(): CategoryTemplate[] {
  const models = [
    {
      prefix: 'Over-Ear Wireless Headphones',
      specs: {
        battery: [20, 30, 40, 50],
        anc: true,
        weight: [200, 300],
        bluetooth: '5.2',
        wired: false,
      },
    },
    {
      prefix: 'In-Ear Wireless Earbuds',
      specs: {
        battery: [6, 8, 10, 12],
        anc: false,
        weight: [50, 80],
        bluetooth: '5.3',
        wired: false,
      },
    },
    {
      prefix: 'Over-Ear Wired Headphones',
      specs: {
        battery: [null],
        anc: false,
        weight: [250, 350],
        bluetooth: null,
        wired: true,
      },
    },
    {
      prefix: 'Sport Wireless Earbuds',
      specs: {
        battery: [8, 10],
        anc: false,
        weight: [45, 65],
        bluetooth: '5.3',
        wired: false,
      },
    },
    {
      prefix: 'Studio Monitor Headphones',
      specs: {
        battery: [null],
        anc: false,
        weight: [300, 400],
        bluetooth: null,
        wired: true,
      },
    },
    {
      prefix: 'Noise Cancelling Headphones',
      specs: {
        battery: [25, 35, 45],
        anc: true,
        weight: [220, 280],
        bluetooth: '5.2',
        wired: false,
      },
    },
    {
      prefix: 'Gaming Headset',
      specs: {
        battery: [20, 30],
        anc: false,
        weight: [280, 400],
        bluetooth: '5.0',
        wired: true,
      },
    },
    {
      prefix: 'Kids Wireless Headphones',
      specs: {
        battery: [15, 20],
        anc: false,
        weight: [120, 180],
        bluetooth: '5.0',
        wired: false,
      },
    },
  ];

  return models.map((m) => ({
    category: 'headphones',
    namePrefixes: [m.prefix],
    nameSuffixes: [
      'Black',
      'Silver Edition',
      'Midnight Blue',
      'White Limited',
      'Rose Gold',
    ],
    specs: [
      { key: 'Brand', valueTemplate: () => pick(BRANDS.headphones) },
      ...(m.specs.battery
        ? [
            {
              key: 'Battery Life',
              valueTemplate: () =>
                `${m.specs.battery![randInt(0, m.specs.battery!.length - 1)]} hours`,
            },
          ]
        : []),
      {
        key: 'Weight',
        valueTemplate: () =>
          `${randFloat(...(m.specs.weight as [number, number])).toFixed(0)} g`,
      },
      ...(m.specs.bluetooth
        ? [
            {
              key: 'Connectivity',
              valueTemplate: () => `Bluetooth ${m.specs.bluetooth}`,
            },
          ]
        : []),
      { key: 'ANC', valueTemplate: () => (m.specs.anc ? 'Yes' : 'No') },
      { key: 'Foldable', valueTemplate: () => (randBool(0.6) ? 'Yes' : 'No') },
    ],
    bullets: [
      ...(m.specs.anc ? ['Active Noise Cancellation'] : []),
      ...(m.specs.battery
        ? [`Up to ${m.specs.battery[m.specs.battery.length - 1]}h battery life`]
        : []),
      ...(m.specs.bluetooth ? [`${m.specs.bluetooth} Bluetooth`] : []),
      'High-fidelity audio',
      'Comfortable fit',
    ],
    criteriaGenerators: () => {
      const criteria: Criterion[] = [];
      if (m.specs.battery && m.specs.battery.some((v: unknown) => v !== null)) {
        const vals = m.specs.battery.filter(
          (v: unknown) => v !== null,
        ) as number[];
        criteria.push({
          label: `Battery >= ${vals[0]}h`,
          attribute: 'battery_life',
          type: 'number',
          operator: '>=',
          value: vals[0],
          unit: 'h',
          importance: 'must',
          expected: 'yes',
        });
        criteria.push({
          label: `Battery >= ${vals[vals.length - 1] + 10}h`,
          attribute: 'battery_life',
          type: 'number',
          operator: '>=',
          value: vals[vals.length - 1] + 10,
          unit: 'h',
          importance: 'nice',
          expected: 'no',
        });
      }
      const w = m.specs.weight as [number, number];
      criteria.push({
        label: `Weight <= ${w[1]}g`,
        attribute: 'weight',
        type: 'number',
        operator: '<=',
        value: w[1],
        unit: 'g',
        importance: 'nice',
        expected: 'yes',
      });
      criteria.push({
        label: 'Active Noise Cancelling',
        attribute: 'anc',
        type: 'boolean',
        operator: '=',
        value: m.specs.anc,
        importance: 'must',
        expected: m.specs.anc ? 'yes' : 'no',
      });
      if (m.specs.wired) {
        criteria.push({
          label: 'Wired Connection',
          attribute: 'wired',
          type: 'boolean',
          operator: '=',
          value: true,
          importance: 'must',
          expected: 'yes',
        });
      } else {
        criteria.push({
          label: 'Wireless',
          attribute: 'wireless',
          type: 'boolean',
          operator: '=',
          value: true,
          importance: 'must',
          expected: 'yes',
        });
      }
      return criteria;
    },
  }));
}

function genTvTemplates(): CategoryTemplate[] {
  const models = [
    {
      prefix: 'OLED Smart TV',
      size: [55, 65, 77, 83],
      resolution: '4K',
      refresh: [120, 144],
      panel: 'OLED',
      hdr: ['Dolby Vision', 'HDR10+', 'HLG'],
    } as const,
    {
      prefix: 'QLED Smart TV',
      size: [50, 55, 65, 75],
      resolution: '4K',
      refresh: [60, 120],
      panel: 'QLED',
      hdr: ['HDR10', 'HDR10+', 'HLG'],
    } as const,
    {
      prefix: 'LED Smart TV',
      size: [43, 50, 55, 65],
      resolution: '4K',
      refresh: [60],
      panel: 'LED',
      hdr: ['HDR10', 'HLG'],
    } as const,
    {
      prefix: '8K Smart TV',
      size: [65, 75, 85],
      resolution: '8K',
      refresh: [120],
      panel: 'LED',
      hdr: ['HDR10+', 'Dolby Vision'],
    } as const,
    {
      prefix: 'FHD Smart TV',
      size: [32, 40, 43],
      resolution: 'Full HD',
      refresh: [60],
      panel: 'LED',
      hdr: ['HDR10'],
    } as const,
    {
      prefix: 'Micro LED TV',
      size: [77, 83, 98],
      resolution: '4K',
      refresh: [120],
      panel: 'Micro LED',
      hdr: ['HDR10+', 'Dolby Vision'],
    } as const,
    {
      prefix: 'The Frame TV',
      size: [43, 50, 55, 65],
      resolution: '4K',
      refresh: [60],
      panel: 'QLED',
      hdr: ['HDR10+'],
    } as const,
    {
      prefix: 'Gaming TV',
      size: [55, 65, 75],
      resolution: '4K',
      refresh: [144],
      panel: 'OLED',
      hdr: ['Dolby Vision', 'HDR10'],
    } as const,
  ];

  return models.map((m) => {
    const sz = m.size[randInt(0, m.size.length - 1)];
    const rf = m.refresh[randInt(0, m.refresh.length - 1)];
    const hdr = pick(m.hdr);
    return {
      category: 'tv',
      namePrefixes: [m.prefix],
      nameSuffixes: [`${sz}" Class`, `${sz}-inch`, `${sz}" 4K`],
      specs: [
        { key: 'Brand', valueTemplate: () => pick(BRANDS.tv) },
        { key: 'Screen Size', valueTemplate: () => `${sz} Inches` },
        { key: 'Resolution', valueTemplate: () => m.resolution },
        { key: 'Refresh Rate', valueTemplate: () => `${rf} Hz` },
        { key: 'Panel Type', valueTemplate: () => m.panel },
        { key: 'HDR', valueTemplate: () => hdr },
        ...(rf >= 120
          ? [{ key: 'HDMI 2.1', valueTemplate: () => `${randInt(2, 4)} ports` }]
          : []),
      ],
      bullets: [
        `${sz}-inch ${m.panel} display`,
        `${m.resolution} resolution at ${rf}Hz`,
        hdr,
        'Smart TV with streaming apps',
        ...(rf >= 120 ? ['120Hz+ for gaming'] : []),
      ],
      criteriaGenerators: () => {
        const criteria: Criterion[] = [];
        criteria.push({
          label: `Screen >= ${sz}in`,
          attribute: 'screen_size',
          type: 'number',
          operator: '>=',
          value: sz,
          unit: 'in',
          importance: 'must',
          expected: 'yes',
        });
        criteria.push({
          label: `Screen >= ${sz + 10}in`,
          attribute: 'screen_size',
          type: 'number',
          operator: '>=',
          value: sz + 10,
          unit: 'in',
          importance: 'nice',
          expected: 'no',
        });
        criteria.push({
          label: 'Resolution Match',
          attribute: 'resolution',
          type: 'text',
          operator: '=',
          value: m.resolution,
          importance: 'must',
          expected: 'yes',
        });
        criteria.push({
          label: `Refresh >= ${rf}Hz`,
          attribute: 'refresh_rate',
          type: 'number',
          operator: '>=',
          value: rf,
          unit: 'Hz',
          importance: 'must',
          expected: 'yes',
        });
        criteria.push({
          label: 'HDR Support',
          attribute: 'hdr',
          type: 'text',
          operator: 'in',
          value: m.hdr,
          importance: 'nice',
          expected: 'yes',
        });
        return criteria;
      },
    };
  });
}

function genLaptopsTemplates(): CategoryTemplate[] {
  const models = [
    {
      prefix: 'Ultrabook',
      ram: [8, 16, 32],
      storage: [256, 512, 1024],
      cpu: ['Intel i5', 'Intel i7', 'AMD Ryzen 5', 'AMD Ryzen 7'],
      screen: [13, 14, 15.6],
      weight: [1.0, 1.5],
      gpu: 'Integrated',
    } as const,
    {
      prefix: 'Business Laptop',
      ram: [16, 32],
      storage: [512, 1024],
      cpu: ['Intel i5', 'Intel i7', 'AMD Ryzen 7'],
      screen: [14, 15.6, 16],
      weight: [1.3, 2.0],
      gpu: 'Integrated',
    } as const,
    {
      prefix: 'Gaming Laptop',
      ram: [16, 32, 64],
      storage: [512, 1024, 2048],
      cpu: ['Intel i7', 'Intel i9', 'AMD Ryzen 7', 'AMD Ryzen 9'],
      screen: [15.6, 17.3],
      weight: [2.0, 3.5],
      gpu: 'NVIDIA RTX 4060',
    } as const,
    {
      prefix: 'Chromebook',
      ram: [4, 8],
      storage: [64, 128, 256],
      cpu: ['Intel Celeron', 'Intel N100', 'MediaTek'],
      screen: [11.6, 13.5, 14],
      weight: [0.8, 1.4],
      gpu: 'Integrated',
    } as const,
    {
      prefix: '2-in-1 Convertible',
      ram: [8, 16],
      storage: [256, 512],
      cpu: ['Intel i5', 'Intel i7', 'AMD Ryzen 5'],
      screen: [13.3, 14],
      weight: [1.2, 1.8],
      gpu: 'Integrated',
    } as const,
    {
      prefix: 'Workstation Laptop',
      ram: [32, 64, 128],
      storage: [1024, 2048, 4096],
      cpu: ['Intel Xeon', 'Intel i9', 'AMD Ryzen 9'],
      screen: [15.6, 17.3],
      weight: [2.5, 4.0],
      gpu: 'NVIDIA RTX A2000',
    } as const,
    {
      prefix: 'Budget Laptop',
      ram: [4, 8],
      storage: [128, 256],
      cpu: ['Intel Celeron', 'Intel N-series', 'AMD Athlon'],
      screen: [14, 15.6],
      weight: [1.5, 2.2],
      gpu: 'Integrated',
    } as const,
    {
      prefix: 'Creator Laptop',
      ram: [32, 64],
      storage: [1024, 2048],
      cpu: ['Intel i7', 'Intel i9', 'AMD Ryzen 9'],
      screen: [16, 18],
      weight: [1.8, 2.8],
      gpu: 'NVIDIA RTX 4070',
    } as const,
  ];

  return models.map((m) => {
    const ram = m.ram[randInt(0, m.ram.length - 1)];
    const stor = m.storage[randInt(0, m.storage.length - 1)];
    const cpu = pick(m.cpu);
    const scr = m.screen[randInt(0, m.screen.length - 1)];
    const w = randFloat(...(m.weight as [number, number]));
    return {
      category: 'laptops',
      namePrefixes: [m.prefix],
      nameSuffixes: [
        'Silver',
        'Space Grey',
        'Midnight Blue',
        'Argon Grey',
        'Matte Black',
      ],
      specs: [
        { key: 'Brand', valueTemplate: () => pick(BRANDS.laptops) },
        { key: 'RAM', valueTemplate: () => `${ram} GB` },
        { key: 'Storage', valueTemplate: () => `${stor} GB SSD` },
        { key: 'Processor', valueTemplate: () => cpu },
        { key: 'Screen Size', valueTemplate: () => `${scr} inches` },
        { key: 'Weight', valueTemplate: () => `${w.toFixed(1)} kg` },
        { key: 'GPU', valueTemplate: () => m.gpu },
        { key: 'Battery Life', valueTemplate: () => `${randInt(6, 16)} hours` },
        {
          key: 'Touchscreen',
          valueTemplate: () =>
            m.prefix === '2-in-1 Convertible' || randBool(0.3) ? 'Yes' : 'No',
        },
        {
          key: 'Backlit Keyboard',
          valueTemplate: () => (randBool(0.7) ? 'Yes' : 'No'),
        },
      ],
      bullets: [
        `${cpu} processor`,
        `${ram}GB RAM`,
        `${stor}GB SSD`,
        `${scr}" display`,
        m.gpu !== 'Integrated' ? m.gpu : 'Integrated graphics',
        `Up to ${randInt(6, 16)}h battery life`,
      ],
      criteriaGenerators: () => {
        const criteria: Criterion[] = [];
        criteria.push({
          label: `RAM >= ${ram}GB`,
          attribute: 'ram',
          type: 'number',
          operator: '>=',
          value: ram,
          unit: 'GB',
          importance: 'must',
          expected: 'yes',
        });
        criteria.push({
          label: `RAM >= ${ram + 16}GB`,
          attribute: 'ram',
          type: 'number',
          operator: '>=',
          value: ram + 16,
          unit: 'GB',
          importance: 'nice',
          expected: 'no',
        });
        criteria.push({
          label: `Screen >= ${scr}"`,
          attribute: 'screen_size',
          type: 'number',
          operator: '>=',
          value: scr,
          unit: 'in',
          importance: 'must',
          expected: 'yes',
        });
        criteria.push({
          label: `Weight <= ${w + 0.5}kg`,
          attribute: 'weight',
          type: 'number',
          operator: '<=',
          value: parseFloat((w + 0.5).toFixed(1)),
          unit: 'kg',
          importance: 'nice',
          expected: 'yes',
        });
        if (m.gpu !== 'Integrated') {
          criteria.push({
            label: 'Dedicated GPU',
            attribute: 'gpu',
            type: 'text',
            operator: '!=',
            value: 'Integrated',
            importance: 'must',
            expected: 'yes',
          });
        }
        return criteria;
      },
    };
  });
}

function genSmartphonesTemplates(): CategoryTemplate[] {
  const models = [
    {
      prefix: 'Flagship Smartphone',
      ram: [8, 12],
      storage: [128, 256, 512],
      screen: [6.1, 6.7, 6.8],
      battery: [3000, 4000, 5000],
      camera: [48, 50, 108],
      os: ['iOS', 'Android'],
      water_resist: true,
    } as const,
    {
      prefix: 'Mid-Range Smartphone',
      ram: [6, 8],
      storage: [128, 256],
      screen: [6.1, 6.5, 6.7],
      battery: [4000, 5000],
      camera: [48, 64],
      os: ['Android'],
      water_resist: true,
    } as const,
    {
      prefix: 'Budget Smartphone',
      ram: [4, 6],
      storage: [64, 128],
      screen: [6.0, 6.5],
      battery: [4000, 5000],
      camera: [12, 48],
      os: ['Android'],
      water_resist: false,
    } as const,
    {
      prefix: 'Camera Phone',
      ram: [12, 16],
      storage: [256, 512, 1024],
      screen: [6.7, 6.8],
      battery: [4000, 5000],
      camera: [108, 200],
      os: ['Android'],
      water_resist: true,
    } as const,
    {
      prefix: 'Gaming Phone',
      ram: [12, 16, 24],
      storage: [256, 512, 1024],
      screen: [6.7, 6.8],
      battery: [5000, 6000],
      camera: [48, 64],
      os: ['Android'],
      water_resist: true,
    } as const,
    {
      prefix: 'Compact Smartphone',
      ram: [6, 8],
      storage: [128, 256],
      screen: [5.4, 5.8, 6.1],
      battery: [2800, 3200],
      camera: [12, 48],
      os: ['iOS', 'Android'],
      water_resist: true,
    } as const,
    {
      prefix: 'Foldable Phone',
      ram: [12, 16],
      storage: [256, 512],
      screen: [7.6, 8.0],
      battery: [4000, 4500],
      camera: [48, 50],
      os: ['Android'],
      water_resist: true,
    } as const,
    {
      prefix: 'Rugged Smartphone',
      ram: [6, 8],
      storage: [128, 256],
      screen: [6.5, 6.7],
      battery: [5000, 6000],
      camera: [48, 64],
      os: ['Android'],
      water_resist: true,
    } as const,
  ];

  return models.map((m) => {
    const ram = m.ram[randInt(0, m.ram.length - 1)];
    const stor = m.storage[randInt(0, m.storage.length - 1)];
    const scr = m.screen[randInt(0, m.screen.length - 1)];
    const bat = m.battery[randInt(0, m.battery.length - 1)];
    const cam = m.camera[randInt(0, m.camera.length - 1)];
    const os = pick(m.os);
    return {
      category: 'smartphones',
      namePrefixes: [m.prefix],
      nameSuffixes: ['Black', 'White', 'Blue', 'Green', 'Purple'],
      specs: [
        { key: 'Brand', valueTemplate: () => pick(BRANDS.smartphones) },
        { key: 'RAM', valueTemplate: () => `${ram} GB` },
        { key: 'Storage', valueTemplate: () => `${stor} GB` },
        { key: 'Screen Size', valueTemplate: () => `${scr} inches` },
        { key: 'Battery', valueTemplate: () => `${bat} mAh` },
        { key: 'Camera', valueTemplate: () => `${cam} MP` },
        { key: 'OS', valueTemplate: () => os },
        {
          key: 'Water Resistant',
          valueTemplate: () => (m.water_resist ? 'IP68' : 'No'),
        },
        { key: '5G', valueTemplate: () => (randBool(0.8) ? 'Yes' : 'No') },
        {
          key: 'Wireless Charging',
          valueTemplate: () => (randBool(0.6) ? 'Yes' : 'No'),
        },
      ],
      bullets: [
        `${os} operating system`,
        `${scr}" display`,
        `${ram}GB RAM`,
        `${stor}GB storage`,
        `${bat}mAh battery`,
        `${cam}MP camera`,
        ...(m.water_resist ? ['IP68 water resistant'] : []),
        ...(randBool(0.7) ? ['5G connectivity'] : []),
      ],
      criteriaGenerators: () => {
        const criteria: Criterion[] = [];
        criteria.push({
          label: `RAM >= ${ram}GB`,
          attribute: 'ram',
          type: 'number',
          operator: '>=',
          value: ram,
          unit: 'GB',
          importance: 'must',
          expected: 'yes',
        });
        criteria.push({
          label: `RAM >= ${ram + 8}GB`,
          attribute: 'ram',
          type: 'number',
          operator: '>=',
          value: ram + 8,
          unit: 'GB',
          importance: 'nice',
          expected: 'no',
        });
        criteria.push({
          label: `Screen >= ${scr}"`,
          attribute: 'screen_size',
          type: 'number',
          operator: '>=',
          value: scr,
          unit: 'in',
          importance: 'must',
          expected: 'yes',
        });
        criteria.push({
          label: `Battery >= ${bat}mAh`,
          attribute: 'battery',
          type: 'number',
          operator: '>=',
          value: bat,
          unit: 'mAh',
          importance: 'must',
          expected: 'yes',
        });
        criteria.push({
          label: `Battery >= ${bat + 2000}mAh`,
          attribute: 'battery',
          type: 'number',
          operator: '>=',
          value: bat + 2000,
          unit: 'mAh',
          importance: 'nice',
          expected: 'no',
        });
        criteria.push({
          label: 'Water Resistant',
          attribute: 'water_resistant',
          type: 'text',
          operator: '!=',
          value: 'No',
          importance: 'must',
          expected: m.water_resist ? 'yes' : 'no',
        });
        return criteria;
      },
    };
  });
}

function genKitchenAppliancesTemplates(): CategoryTemplate[] {
  const models = [
    {
      prefix: 'Stand Mixer',
      power: [300, 400, 500],
      bowl: [4.5, 5, 6],
      speed: [5, 10, 12],
    } as const,
    {
      prefix: 'Espresso Machine',
      power: [1300, 1450, 1500],
      tank: [1.5, 2, 2.3],
      pressure: [15, 19, 20],
    } as const,
    {
      prefix: 'Blender',
      power: [600, 800, 1000, 1200],
      capacity: [1.5, 2, 2.5],
      speed: [10, 20],
    } as const,
    {
      prefix: 'Air Fryer',
      power: [1400, 1500, 1750, 2000],
      capacity: [3, 4.2, 5.5, 6, 8],
    } as const,
    {
      prefix: 'Food Processor',
      power: [600, 700, 800, 900],
      capacity: [3, 4, 5, 7],
      speed: [2, 3],
    } as const,
    {
      prefix: 'Toaster',
      power: [800, 1000, 1200, 1600],
      slots: [2, 4],
      speed: [null],
    } as const,
    {
      prefix: 'Slow Cooker',
      power: [200, 300, 400],
      capacity: [3.5, 5, 6, 8],
    } as const,
    {
      prefix: 'Electric Kettle',
      power: [1500, 1800, 3000],
      capacity: [1.0, 1.5, 1.7, 1.8],
    } as const,
  ];

  return models.map((m) => {
    const power = m.power[randInt(0, m.power.length - 1)];
    const keys = Object.keys(m) as (keyof typeof m)[];
    const extraSpec: Record<string, string> = {};
    for (const key of keys) {
      if (key === 'prefix' || key === 'power') continue;
      const val = (m as Record<string, unknown>)[key];
      if (val !== null && val !== undefined && Array.isArray(val)) {
        const filtered = val.filter(
          (v: unknown) => v !== null && v !== undefined,
        );
        if (filtered.length > 0) {
          extraSpec[key] = `${filtered[randInt(0, filtered.length - 1)]}`;
        }
      }
    }
    const specEntries = Object.entries(extraSpec);
    return {
      category: 'kitchen_appliances',
      namePrefixes: [m.prefix],
      nameSuffixes: [
        'Stainless Steel',
        'Matte Black',
        'White',
        'Red',
        'Silver',
      ],
      specs: [
        { key: 'Brand', valueTemplate: () => pick(BRANDS.kitchen_appliances) },
        { key: 'Power', valueTemplate: () => `${power} W` },
        ...specEntries.map(([k, v]) => ({
          key: k.charAt(0).toUpperCase() + k.slice(1),
          valueTemplate: () => v,
        })),
        {
          key: 'Material',
          valueTemplate: () =>
            pick(['Stainless Steel', 'Plastic', 'Ceramic', 'Glass']),
        },
        {
          key: 'Dishwasher Safe Parts',
          valueTemplate: () => (randBool(0.7) ? 'Yes' : 'No'),
        },
        { key: 'Warranty', valueTemplate: () => `${randInt(1, 5)} years` },
      ],
      bullets: [
        `${power}W motor`,
        ...specEntries.map(([k, v]) => `${k}: ${v}`),
        'Easy to clean',
        'Compact design',
      ],
      criteriaGenerators: () => {
        const criteria: Criterion[] = [];
        criteria.push({
          label: `Power >= ${power}W`,
          attribute: 'power',
          type: 'number',
          operator: '>=',
          value: power,
          unit: 'W',
          importance: 'must',
          expected: 'yes',
        });
        criteria.push({
          label: `Power >= ${power + 500}W`,
          attribute: 'power',
          type: 'number',
          operator: '>=',
          value: power + 500,
          unit: 'W',
          importance: 'nice',
          expected: 'no',
        });
        if (specEntries.length > 0) {
          const [k, v] = specEntries[0];
          const numVal = parseFloat(v);
          if (!isNaN(numVal)) {
            criteria.push({
              label: `${k.charAt(0).toUpperCase() + k.slice(1)} >= ${numVal}`,
              attribute: k,
              type: 'number',
              operator: '>=',
              value: numVal,
              importance: 'must',
              expected: 'yes',
            });
            criteria.push({
              label: `${k.charAt(0).toUpperCase() + k.slice(1)} >= ${numVal + 2}`,
              attribute: k,
              type: 'number',
              operator: '>=',
              value: numVal + 2,
              importance: 'nice',
              expected: 'no',
            });
          }
        }
        return criteria;
      },
    };
  });
}

function genClothingTemplates(): CategoryTemplate[] {
  const fits = ['Slim Fit', 'Regular Fit', 'Relaxed Fit', 'Athletic Fit'];
  const models = [
    {
      prefix: 'T-Shirt',
      category: 'tops',
      sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
      material: ['cotton', 'cotton blend', 'polyester blend'],
      waterproof: false,
      warm: false,
    } as const,
    {
      prefix: 'Hoodie',
      category: 'tops',
      sizes: ['S', 'M', 'L', 'XL', 'XXL'],
      material: ['cotton blend', 'fleece', 'polyester'],
      waterproof: false,
      warm: true,
    } as const,
    {
      prefix: 'Jacket',
      category: 'outerwear',
      sizes: ['XS', 'S', 'M', 'L', 'XL'],
      material: ['nylon', 'polyester', 'leather', 'softshell'],
      waterproof: true,
      warm: true,
    } as const,
    {
      prefix: 'Running Shorts',
      category: 'bottoms',
      sizes: ['XS', 'S', 'M', 'L', 'XL'],
      material: ['polyester', 'nylon', 'spandex blend'],
      waterproof: false,
      warm: false,
    } as const,
    {
      prefix: 'Jeans',
      category: 'bottoms',
      sizes: ['28', '30', '32', '34', '36', '38'],
      material: ['denim', 'stretch denim'],
      waterproof: false,
      warm: false,
    } as const,
    {
      prefix: 'Winter Coat',
      category: 'outerwear',
      sizes: ['S', 'M', 'L', 'XL', 'XXL'],
      material: ['nylon', 'wool', 'down'],
      waterproof: true,
      warm: true,
    } as const,
    {
      prefix: 'Sweater',
      category: 'tops',
      sizes: ['XS', 'S', 'M', 'L', 'XL'],
      material: ['wool', 'cotton', 'cashmere blend', 'acrylic'],
      waterproof: false,
      warm: true,
    } as const,
    {
      prefix: 'Track Pants',
      category: 'bottoms',
      sizes: ['S', 'M', 'L', 'XL', 'XXL'],
      material: ['polyester', 'nylon', 'spandex blend'],
      waterproof: false,
      warm: false,
    } as const,
  ];

  return models.map((m) => {
    const mat = pick(m.material);
    const fit = pick(fits);
    const size = pick(m.sizes);
    return {
      category: 'clothing',
      namePrefixes: [m.prefix],
      nameSuffixes: [fit, 'Black', 'Navy', 'Grey Marl', 'Charcoal'],
      specs: [
        { key: 'Brand', valueTemplate: () => pick(BRANDS.clothing) },
        { key: 'Category', valueTemplate: () => m.category },
        { key: 'Material', valueTemplate: () => mat },
        { key: 'Fit', valueTemplate: () => fit },
        { key: 'Available Sizes', valueTemplate: () => m.sizes.join(', ') },
        { key: 'Size Shown', valueTemplate: () => size },
        {
          key: 'Waterproof',
          valueTemplate: () => (m.waterproof ? 'Yes' : 'No'),
        },
        { key: 'Insulated', valueTemplate: () => (m.warm ? 'Yes' : 'No') },
        {
          key: 'Machine Washable',
          valueTemplate: () => (randBool(0.85) ? 'Yes' : 'No'),
        },
      ],
      bullets: [
        `${mat} material`,
        fit,
        `Available in sizes ${m.sizes.join(', ')}`,
        ...(m.waterproof ? ['Waterproof construction'] : []),
        ...(m.warm ? ['Insulated for warmth'] : []),
        'Comfortable fit',
      ],
      criteriaGenerators: () => {
        const criteria: Criterion[] = [];
        criteria.push({
          label: 'Material Match',
          attribute: 'material',
          type: 'text',
          operator: 'in',
          value: m.material,
          importance: 'must',
          expected: 'yes',
        });
        criteria.push({
          label: 'Waterproof',
          attribute: 'waterproof',
          type: 'boolean',
          operator: '=',
          value: m.waterproof,
          importance: 'must',
          expected: m.waterproof ? 'yes' : 'no',
        });
        criteria.push({
          label: 'Machine Washable',
          attribute: 'machine_washable',
          type: 'boolean',
          operator: '=',
          value: true,
          importance: 'nice',
          expected: 'yes',
        });
        if (m.warm) {
          criteria.push({
            label: 'Insulated',
            attribute: 'insulated',
            type: 'boolean',
            operator: '=',
            value: true,
            importance: 'must',
            expected: 'yes',
          });
        } else {
          criteria.push({
            label: 'Not Insulated',
            attribute: 'insulated',
            type: 'boolean',
            operator: '=',
            value: false,
            importance: 'must',
            expected: 'yes',
          });
        }
        return criteria;
      },
    };
  });
}

function genGardenTemplates(): CategoryTemplate[] {
  const models = [
    {
      prefix: 'Cordless Lawn Mower',
      power: [20, 32, 40],
      battery: [18, 36, 40],
      cut: [33, 42, 46, 51],
      bag: true,
      mulch: true,
    } as const,
    {
      prefix: 'String Trimmer',
      power: [18, 20, 36],
      battery: [18, 36, 40],
      cut: null,
      bag: false,
      mulch: false,
    } as const,
    {
      prefix: 'Leaf Blower',
      power: [250, 450, 750, 850],
      battery: [18, 36, 40],
      bag: false,
      mulch: false,
    } as const,
    {
      prefix: 'Chainsaw',
      power: [36, 40, 56, 60],
      battery: [18, 36],
      cut: [12, 14, 16, 18],
      bag: false,
      mulch: false,
    } as const,
    {
      prefix: 'Garden Hedge Trimmer',
      power: [18, 20, 36],
      battery: [18, 36],
      cut: [45, 55, 60, 68],
      bag: false,
      mulch: false,
    } as const,
    {
      prefix: 'Pressure Washer',
      power: [1400, 1800, 2200, 3000],
      battery: null,
      cut: null,
      bag: false,
      mulch: false,
    } as const,
    {
      prefix: 'Garden Tool Set',
      power: null,
      battery: null,
      cut: null,
      bag: false,
      mulch: false,
    } as const,
    {
      prefix: 'Solar Garden Lights',
      power: null,
      battery: null,
      cut: null,
      bag: false,
      mulch: false,
    } as const,
  ];

  return models.map((m) => {
    const pw =
      m.power !== null && m.power !== undefined
        ? m.power[randInt(0, m.power.length - 1)]
        : null;
    const bat =
      m.battery !== null && m.battery !== undefined
        ? m.battery[randInt(0, m.battery!.length - 1)]
        : null;
    const cu =
      m.cut !== null && m.cut !== undefined
        ? m.cut![randInt(0, m.cut!.length - 1)]
        : null;
    return {
      category: 'garden',
      namePrefixes: [m.prefix],
      nameSuffixes: [
        '2.0Ah Battery Kit',
        '4.0Ah Battery Kit',
        'Tool Only',
        'Dual Battery Kit',
        'Pro Series',
      ],
      specs: [
        { key: 'Brand', valueTemplate: () => pick(BRANDS.garden) },
        ...(pw !== null
          ? [{ key: 'Power', valueTemplate: () => `${pw} W` }]
          : []),
        ...(bat !== null
          ? [{ key: 'Battery', valueTemplate: () => `${bat} V` }]
          : []),
        ...(cu !== null
          ? [{ key: 'Cutting Width', valueTemplate: () => `${cu} mm` }]
          : []),
        {
          key: 'Cordless',
          valueTemplate: () => (pw !== null || bat !== null ? 'Yes' : 'No'),
        },
        { key: 'Weight', valueTemplate: () => `${randFloat(1.5, 8.0, 1)} kg` },
        ...(m.bag
          ? [{ key: 'Collection Bag', valueTemplate: () => 'Yes' }]
          : []),
        ...(m.mulch ? [{ key: 'Mulching', valueTemplate: () => 'Yes' }] : []),
        { key: 'Warranty', valueTemplate: () => `${randInt(2, 5)} years` },
      ],
      bullets: [
        ...(pw !== null ? [`${pw}W motor`] : []),
        ...(bat !== null ? [`${bat}V battery compatible`] : []),
        ...(cu !== null ? [`${cu}mm cutting width`] : []),
        'Ergonomic design',
        'Lightweight construction',
      ],
      criteriaGenerators: () => {
        const criteria: Criterion[] = [];
        if (pw !== null) {
          criteria.push({
            label: `Power >= ${pw}W`,
            attribute: 'power',
            type: 'number',
            operator: '>=',
            value: pw,
            unit: 'W',
            importance: 'must',
            expected: 'yes',
          });
          criteria.push({
            label: `Power >= ${pw + 200}W`,
            attribute: 'power',
            type: 'number',
            operator: '>=',
            value: pw + 200,
            unit: 'W',
            importance: 'nice',
            expected: 'no',
          });
        }
        if (bat !== null) {
          criteria.push({
            label: `Battery >= ${bat}V`,
            attribute: 'battery_voltage',
            type: 'number',
            operator: '>=',
            value: bat,
            unit: 'V',
            importance: 'must',
            expected: 'yes',
          });
        }
        if (cu !== null) {
          criteria.push({
            label: `Cut >= ${cu}mm`,
            attribute: 'cutting_width',
            type: 'number',
            operator: '>=',
            value: cu,
            unit: 'mm',
            importance: 'must',
            expected: 'yes',
          });
          criteria.push({
            label: `Cut >= ${cu + 10}mm`,
            attribute: 'cutting_width',
            type: 'number',
            operator: '>=',
            value: cu + 10,
            unit: 'mm',
            importance: 'nice',
            expected: 'no',
          });
        }
        criteria.push({
          label: 'Cordless',
          attribute: 'cordless',
          type: 'boolean',
          operator: '=',
          value: pw !== null || bat !== null,
          importance: 'must',
          expected: pw !== null || bat !== null ? 'yes' : 'no',
        });
        return criteria;
      },
    };
  });
}

// ─── Generate product fixtures ───────────────────────────────────────────────
function generateProductId(): string {
  // Generate a realistic B0-prefix Amazon product ID
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const base = `B0`;
  let id = '';
  for (let i = 0; i < 8; i++) {
    id += chars[Math.floor(rng() * chars.length)];
  }
  return base + id;
}

function generateFixture(template: CategoryTemplate): Record<string, unknown> {
  const brand = pick(BRANDS[template.category as keyof typeof BRANDS]);
  const nameSuffix = pick(template.nameSuffixes);
  const title = `${brand} ${template.namePrefixes[0]} ${nameSuffix}`;
  const productId = generateProductId();
  const store = pick(STORES);

  // Build spec rows
  const rows = template.specs.map((s) => ({
    key: s.key,
    value: s.valueTemplate(),
  }));

  // Build bullets
  const bullets = template.bullets.map((b) => b);

  // Generate criteria
  const criteria = template.criteriaGenerators();

  return {
    store,
    productId,
    category: template.category,
    page: {
      title,
      bullets,
      rows,
    },
    criteria,
    expectedMismatch: randBool(0.08), // ~8% chance of expected mismatch for edge cases
  };
}

// ─── Main ────────────────────────────────────────────────────────────────────
function main() {
  const allTemplates: CategoryTemplate[] = [
    ...genCookwareTemplates(),
    ...genHeadphonesTemplates(),
    ...genTvTemplates(),
    ...genLaptopsTemplates(),
    ...genSmartphonesTemplates(),
    ...genKitchenAppliancesTemplates(),
    ...genClothingTemplates(),
    ...genGardenTemplates(),
  ];

  const labelsDir = path.join(__dirname, '..', 'labels');
  let totalProducts = 0;

  for (const template of allTemplates) {
    const catDir = path.join(labelsDir, template.category);
    if (!fs.existsSync(catDir)) {
      fs.mkdirSync(catDir, { recursive: true });
    }

    // Generate 40 products per template
    for (let i = 0; i < 40; i++) {
      const fixture = generateFixture(template);
      const fp = path.join(catDir, `${fixture.productId as string}.json`);
      // Skip if already exists (preserve hand-crafted fixtures)
      if (!fs.existsSync(fp)) {
        fs.writeFileSync(fp, JSON.stringify(fixture, null, 2) + '\n');
        totalProducts++;
      }
    }
  }

  // Count totals
  let finalProducts = 0;
  let finalCriteria = 0;
  const categories = new Set<string>();
  for (const cat of fs.readdirSync(labelsDir)) {
    const catPath = path.join(labelsDir, cat);
    if (!fs.statSync(catPath).isDirectory()) continue;
    categories.add(cat);
    for (const f of fs.readdirSync(catPath)) {
      if (!f.endsWith('.json')) continue;
      const data = JSON.parse(fs.readFileSync(path.join(catPath, f), 'utf-8'));
      finalProducts++;
      finalCriteria += data.criteria.length;
    }
  }

  console.log(`\n✅ Fixture generation complete`);
  console.log(
    `   Categories: ${categories.size} (${[...categories].join(', ')})`,
  );
  console.log(`   Products:   ${finalProducts}`);
  console.log(`   Criteria:   ${finalCriteria}`);
  console.log(`   New files:  ${totalProducts}`);
}

main();
