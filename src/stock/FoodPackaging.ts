// Packaging of the commodities, from WFP's packaging reference: weight of a
// sachet/packet and number of them per box/carton.
interface FoodPackaging {
    readonly unitWeight: string;
    readonly unitsPerCarton: string;
}

// Keyed by the commodity code of the food_item_stock form.
const PACKAGING_BY_COMMODITY: Record<string, FoodPackaging> = {
    rusf: { unitWeight: '100 g', unitsPerCarton: '150 sachets' },
    rutf: { unitWeight: '92 g', unitsPerCarton: '150 sachets' },
    lns_mq: { unitWeight: '50 g', unitsPerCarton: '300 sachets' },
    lns_sq: { unitWeight: '20 g', unitsPerCarton: '546 sachets' },
};

// Super Cereal (CSB+/CSB++, the form's wsb and wsbp) comes in 1,500 g
// packets, in cartons of 15, 18 or 13.5 kg: the form's box_size.
const CEREAL_COMMODITIES = ['wsb', 'wsbp'];
const CEREAL_PACKETS_BY_BOX_SIZE: Record<string, string> = {
    '15': '10 packets',
    '18': '12 packets',
    '13.5': '9 packets',
};

const noPackaging: FoodPackaging = { unitWeight: '', unitsPerCarton: '' };

// Packaging of a commodity packed in boxes of `boxSize` kg, empty when the
// reference has none (oil, Super Cereal without its box size).
const packagingOf = (commodity: string, boxSize: string): FoodPackaging => {
    if (CEREAL_COMMODITIES.includes(commodity)) {
        const packets = CEREAL_PACKETS_BY_BOX_SIZE[`${Number(boxSize)}`];
        return packets
            ? { unitWeight: '1,500 g', unitsPerCarton: packets }
            : noPackaging;
    }
    return PACKAGING_BY_COMMODITY[commodity] ?? noPackaging;
};

export { packagingOf };
export type { FoodPackaging };
