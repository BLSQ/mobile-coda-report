import {
    quantityOf,
    suppliesGiven,
    suppliesByVisit,
    rationsOf,
} from './Ration';

const visit = (values: Record<string, any>) => ({ values });

describe('suppliesGiven', () => {
    it('sums the quantity of each ration type over the visits', () => {
        expect(
            suppliesGiven([
                visit({
                    ration_type_tsfp: 'rusf',
                    _total_number_of_sachets: '14',
                }),
                visit({ ration_type: 'wsbp', _wsbp_packets: '3' }),
                visit({
                    ration_type_tsfp: 'rusf',
                    _total_number_of_sachets: '14',
                }),
            ]),
        ).toEqual([
            { type: 'rusf', quantity: 28 },
            { type: 'wsbp', quantity: 3 },
        ]);
    });

    it('reads the cash total of a cash voucher', () => {
        expect(
            suppliesGiven([
                visit({ ration: 'cash_voucher', _cash_total: '3' }),
            ]),
        ).toEqual([{ type: 'cash_voucher', quantity: 3 }]);
    });

    it('reads ration_quantity when the form records it', () => {
        expect(
            suppliesGiven([
                visit({
                    ration: 'lns_mq',
                    ration_quantity: '2',
                    _total_number_of_sachets: '30',
                }),
            ]),
        ).toEqual([{ type: 'lns_mq', quantity: 2 }]);
    });

    it('ignores the visits recording no ration type', () => {
        expect(
            suppliesGiven([visit({ _total_number_of_sachets: '14' })]),
        ).toEqual([]);
    });

    it('counts a missing or empty quantity as 0', () => {
        expect(
            suppliesGiven([
                visit({ ration: 'rusf' }),
                visit({ ration: 'rusf', _total_number_of_sachets: '' }),
            ]),
        ).toEqual([{ type: 'rusf', quantity: 0 }]);
    });
});

describe('the rations of the medical forms', () => {
    // The medical forms record the ration type as the assistance forms do,
    // but its quantity in `quantity`.
    const medical = (ration: string, quantity: number) =>
        visit({ ration_type_tsfp: ration, quantity });

    it('reads their quantity', () => {
        expect(quantityOf(medical('wsb', 123), '_wsb_packets')).toBe(123);
    });

    it('still reads the field of the ration type first', () => {
        expect(
            quantityOf(
                visit({ ration: 'wsb', _wsb_packets: '3', quantity: 9 }),
                '_wsb_packets',
            ),
        ).toBe(3);
    });

    it('adds them to the rations of the assistance forms', () => {
        expect(
            suppliesGiven([
                medical('wsb', 123),
                visit({ ration: 'lns_mq', _total_number_of_sachets: '30' }),
                medical('rusf', 1),
                visit({
                    ration_type_tsfp: 'rusf',
                    _total_number_of_sachets: '14',
                }),
            ]),
        ).toEqual([
            { type: 'wsb', quantity: 123 },
            { type: 'lns_mq', quantity: 30 },
            { type: 'rusf', quantity: 15 },
        ]);
    });
});

describe('suppliesByVisit', () => {
    const at = (createdAt: string, values: Record<string, any> = {}) => ({
        createdAt: new Date(createdAt),
        values,
    });
    const rusf = (createdAt: string, sachets: string) =>
        at(createdAt, { ration: 'rusf', _total_number_of_sachets: sachets });

    it('gives each assistance visit to the last visit created before it', () => {
        expect(
            suppliesByVisit(
                [at('2026-09-01T09:00'), at('2026-09-15T09:00')],
                [rusf('2026-09-01T11:00', '14'), rusf('2026-09-15T11:00', '7')],
            ),
        ).toEqual([
            [{ type: 'rusf', quantity: 14 }],
            [{ type: 'rusf', quantity: 7 }],
        ]);
    });

    it('gives the assistance visits of the same day to the visit they follow', () => {
        expect(
            suppliesByVisit(
                [at('2026-09-16T09:30'), at('2026-09-16T11:30')],
                [
                    rusf('2026-09-16T11:00', '14'),
                    rusf('2026-09-16T13:00', '14'),
                ],
            ),
        ).toEqual([
            [{ type: 'rusf', quantity: 14 }],
            [{ type: 'rusf', quantity: 14 }],
        ]);
    });

    it('gives an assistance visit created before every visit to the first one', () => {
        expect(
            suppliesByVisit(
                [at('2026-09-15T09:00'), at('2026-09-01T09:00')],
                [rusf('2026-08-30T11:00', '5')],
            ),
        ).toEqual([[{ type: 'rusf', quantity: 5 }], []]);
    });

    it('shows nothing on the visits no assistance visit follows', () => {
        expect(suppliesByVisit([at('2026-09-01T09:00')], [])).toEqual([[]]);
        expect(suppliesByVisit([], [rusf('2026-09-01T11:00', '14')])).toEqual(
            [],
        );
    });
});

describe('suppliesGiven with another ration', () => {
    it('lists the other ration after the main one', () => {
        expect(
            suppliesGiven([
                visit({
                    ration_given: 'rusf',
                    ration_quantity: '14',
                    another_ration_provided: '1',
                    other_ration_specify: 'Oil',
                    other_ration_quantity: 2,
                    other_ration_unit: 'kg',
                }),
            ]),
        ).toEqual([
            { type: 'rusf', quantity: 14 },
            { type: 'Oil (kg)', quantity: 2 },
        ]);
    });
});

describe('several rations given at one visit', () => {
    const form = (formFormId: string, values: Record<string, any>) => ({
        formFormId,
        values,
    });

    // A ration of the ration_repeat group, as the PBWG forms save it.
    const repeated = (ration: string, packets: string) => ({
        ration,
        _sachets_rep: packets,
        _wsb_packets_rep: ration === 'wsb' ? packets : '0',
        _wsbp_packets_rep: ration === 'wsbp' ? packets : '0',
        _rusf_packets_rep: ration === 'rusf' ? packets : '0',
    });

    it('reads the ration_repeat group of the medical forms', () => {
        expect(
            rationsOf(
                form('wfp_coda_medical_follow_up_visit_PBWG', {
                    ration_type: 'RUSF, WSB+, WSB++',
                    ration_repeat: JSON.stringify([
                        repeated('wsb', '2'),
                        repeated('wsbp', '3'),
                        repeated('rusf', '28'),
                    ]),
                    // What the assistance forms read, not the medical ones.
                    _selected_rusf: 'rusf',
                    _rusf_packets: '99',
                }),
            ),
        ).toEqual([
            { type: 'wsb', quantity: 2 },
            { type: 'wsbp', quantity: 3 },
            { type: 'rusf', quantity: 28 },
        ]);
    });

    it('reads the _selected_ fields of the assistance forms', () => {
        expect(
            rationsOf(
                form('wfp_coda_pbwg_assistance_followup', {
                    ration_type: 'RUSF, WSB+, WSB++',
                    _selected_rusf: 'rusf',
                    _selected_wsb: 'wsb',
                    _selected_wsbp: 'wsbp',
                    _rusf_packets: '28',
                    _wsb_packets: '2',
                    _wsbp_packets: '2',
                    // Not selected: not given.
                    _rutf_packets: '5',
                }),
            ),
        ).toEqual([
            { type: 'rusf', quantity: 28 },
            { type: 'wsb', quantity: 2 },
            { type: 'wsbp', quantity: 2 },
        ]);
    });

    it('reads RUTF the same way', () => {
        expect(
            rationsOf(
                form('wfp_coda_pbwg_assistance', {
                    _selected_rutf: 'rutf',
                    _rutf_packets: '35',
                }),
            ),
        ).toEqual([{ type: 'rutf', quantity: 35 }]);
        expect(
            rationsOf(
                form('wfp_coda_medical_visit_PBWG', {
                    ration_repeat: [
                        { ration: 'rutf', _rutf_packets_rep: '35' },
                    ],
                }),
            ),
        ).toEqual([{ type: 'rutf', quantity: 35 }]);
    });

    it('falls back on the other way of recording several rations', () => {
        expect(
            rationsOf(
                form('wfp_coda_pbwg_assistance', {
                    ration_repeat: JSON.stringify([repeated('wsb', '3')]),
                }),
            ),
        ).toEqual([{ type: 'wsb', quantity: 3 }]);
        expect(
            rationsOf(
                form('wfp_coda_medical_visit_PBWG', {
                    _selected_wsb: 'wsb',
                    _wsb_packets: '20',
                }),
            ),
        ).toEqual([{ type: 'wsb', quantity: 20 }]);
    });

    it('reads the totals of the rations selected on the child assistance forms', () => {
        expect(
            rationsOf(
                form('child_assistance_admission_2_u6', {
                    _selected_rutf: 'rutf',
                    _selected_wsb: 'wsb',
                    _selected_wsbp: 'wsbp',
                    _selected_lns_mq: 'lns_mq',
                    _total_number_of_sachets_rusf: '0',
                    _total_number_of_sachets_rutf: '35',
                    _total_wsb_packets: '1',
                    _total_wsbp_packets: '1',
                    _total_lns_packets: '7',
                    _total_number_of_sachets: '35',
                }),
            ),
        ).toEqual([
            { type: 'rutf', quantity: 35 },
            { type: 'wsb', quantity: 1 },
            { type: 'wsbp', quantity: 1 },
            { type: 'lns_mq', quantity: 7 },
        ]);
    });

    it('leaves out a selected type its form gives no quantity for', () => {
        expect(
            rationsOf(
                form('child_assistance_admission_2_u6', {
                    _selected_wsb: 'wsb',
                    _selected_csb: 'csb',
                    _total_wsb_packets: '1',
                }),
            ),
        ).toEqual([{ type: 'wsb', quantity: 1 }]);
    });

    it('sums each ration type over the visits', () => {
        expect(
            suppliesGiven([
                form('wfp_coda_medical_visit_PBWG', {
                    ration_repeat: JSON.stringify([
                        repeated('wsb', '20'),
                        repeated('wsbp', '14'),
                    ]),
                }),
                form('wfp_coda_pbwg_assistance', {
                    _selected_wsb: 'wsb',
                    _selected_rusf: 'rusf',
                    _wsb_packets: '3',
                    _rusf_packets: '14',
                }),
            ]),
        ).toEqual([
            { type: 'wsb', quantity: 23 },
            { type: 'wsbp', quantity: 14 },
            { type: 'rusf', quantity: 14 },
        ]);
    });

    it('reads a repeated ration off _<type>_packets_rep before _sachets_rep', () => {
        expect(
            rationsOf(
                form('wfp_coda_pbwg_assistance_followup', {
                    ration_repeat: JSON.stringify([
                        // As saved: 4 weeks, but 2 packets given.
                        {
                            ration: 'wsb',
                            _sachets_rep: '4',
                            _wsb_packets_rep: '2',
                        },
                        // A manual quantity without _<type>_packets_rep.
                        {
                            ration: 'wsbp',
                            _sachets_rep: '40',
                            manual_quantity: '20',
                        },
                        {
                            ration: 'rusf',
                            _sachets_rep: '-5.57',
                            quantity_manual: '14',
                        },
                        // Nothing but _sachets_rep left.
                        { ration: 'rutf', _sachets_rep: '35' },
                    ]),
                }),
            ),
        ).toEqual([
            { type: 'wsb', quantity: 2 },
            { type: 'wsbp', quantity: 20 },
            { type: 'rusf', quantity: 14 },
            { type: 'rutf', quantity: 35 },
        ]);
    });

    it('ignores a ration_repeat it cannot read', () => {
        expect(
            rationsOf(
                form('wfp_coda_medical_visit_PBWG', {
                    ration_repeat: 'not json',
                    ration: 'rusf',
                    _total_number_of_sachets: '14',
                }),
            ),
        ).toEqual([{ type: 'rusf', quantity: 14 }]);
    });
});

// BSFP/NSEP assistance submissions, as found on the QA server.
describe('rationsOf on the BSFP/NSEP assistance forms', () => {
    it('reads the proposed rations confirmed, without ration_repeat', () => {
        // Child BSFP Assistance: proposal of LNS, RUSF and cash confirmed.
        expect(
            rationsOf(
                visit({
                    _use_proposal: '1',
                    _rations_active: '0',
                    opt_out_of_assistance: '0',
                    _lns_packets: '28',
                    _wsbp_packets: '0',
                    _rusf_packets: '14',
                    _cash_total: '3',
                    ration_quantity: '42',
                }),
            ),
        ).toEqual([
            { type: 'lns_mq', quantity: 28 },
            { type: 'rusf', quantity: 14 },
            { type: 'cash_voucher', quantity: 3 },
        ]);
    });

    it('reads the rations entered in ration_repeat, other included', () => {
        expect(
            rationsOf(
                visit({
                    _use_proposal: '0',
                    _rations_active: '1',
                    _lns_packets: '12',
                    _wsbp_packets: '0',
                    _rusf_packets: '0',
                    _cash_total: '0',
                    ration_repeat: JSON.stringify([
                        {
                            assistance_given: 'in_kind',
                            ration_given: 'lns_mq',
                            _lns_packets_rep: '12',
                        },
                        {
                            assistance_given: 'other',
                            assistance_other_specify: 'LNS- MQ ',
                            main_other_ration_quantity: '28.0',
                            main_other_ration_unit: 'sachet',
                        },
                    ]),
                }),
            ),
        ).toEqual([
            { type: 'lns_mq', quantity: 12 },
            { type: 'LNS- MQ (sachet)', quantity: 28 },
        ]);
    });

    it('reads the cash and oil of the PBWG forms', () => {
        expect(
            rationsOf(
                visit({
                    _rations_active: '0',
                    _use_proposal: '1',
                    _wsb_packets: '4',
                    _wsbp_packets: '0',
                    _rusf_packets: '0',
                    _cash_amount: '5',
                    _oil_total_ml: '500',
                }),
            ),
        ).toEqual([
            { type: 'wsb', quantity: 4 },
            { type: 'cash_voucher', quantity: 5 },
            { type: 'oil_ml', quantity: 500 },
        ]);
    });

    it('reads the single assistance of the earlier versions', () => {
        expect(
            rationsOf(
                visit({
                    assistance_given: 'in_kind',
                    ration_given: 'lns_mq',
                    ration_quantity: '28',
                }),
            ),
        ).toEqual([{ type: 'lns_mq', quantity: 28 }]);
        expect(
            rationsOf(
                visit({
                    assistance_given: 'cash_voucher',
                    _cash_total: '3',
                    _lns_packets: '0',
                    manual_quantity: '3',
                }),
            ),
        ).toEqual([{ type: 'cash_voucher', quantity: 3 }]);
    });

    it('gives nothing when the beneficiary opted out', () => {
        expect(
            rationsOf(
                visit({
                    _rations_active: '0',
                    _use_proposal: '0',
                    opt_out_of_assistance: '1',
                    _lns_packets: '0',
                    _cash_total: '0',
                }),
            ),
        ).toEqual([]);
    });
});
