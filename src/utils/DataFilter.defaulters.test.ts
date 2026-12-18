import {
    defaulterCases,
    entitiesWithVisits,
    agregatedBeneficiaryFolloWup,
    categoryWithData,
} from './DataFilter';
import { eRegister } from './DataByCategory';
import { exitReasonOf, nextVisitDateOf, secondVisitDateOf } from './Filter';
import { timeStampToDate } from './DateFormatter';
import { reportConfig } from '../config/reportConfig';

const day = (offset: number) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return date.toISOString();
};

const visit = (formFormId: string, createdOn: number, values: any) => ({
    formFormId,
    createdAt: day(createdOn),
    values: { visit_date: day(createdOn), ...values },
});

// A TSFP assistance follow-up booking the next visit in `inDays` days.
const assistance = (createdOn: number, inDays: number) =>
    visit('child_assistance_follow_up_2', createdOn, {
        new_next_visit__date__: day(createdOn + inDays),
        number_of_days__int__: '30',
    });

const counterOf = (visits: Array<any>) =>
    defaulterCases(
        [{ id: 'child', visits }],
        new Date(day(-30)),
        new Date(day(1)),
        'TSFP',
    )[0]?.counter ?? 0;

describe('defaulterCases', () => {
    it('counts a missed visit once when the anthropometric follow-up books it too', () => {
        expect(
            counterOf([
                visit('child_antropometric_followUp_tsfp_2', -10, {
                    next_visit_date__date__: day(-3),
                }),
                assistance(-10, 7),
            ]),
        ).toBe(1);
    });

    it('only checks the visit planned last: the child came to the ones before', () => {
        // Planned at -13, came late at -10, then missed -3.
        expect(counterOf([assistance(-20, 7), assistance(-10, 7)])).toBe(1);
    });

    it('does not count a visit the child came to late', () => {
        expect(
            counterOf([
                assistance(-10, 5),
                visit('child_antropometric_followUp_tsfp_2', -3, {}),
            ]),
        ).toBe(0);
    });

    it('does not count a visit planned later', () => {
        expect(counterOf([assistance(-10, 7), assistance(-3, 14)])).toBe(0);
    });

    it('does not count a visit the child came to', () => {
        expect(
            counterOf([
                assistance(-10, 7),
                visit('child_antropometric_followUp_tsfp_2', -3, {}),
            ]),
        ).toBe(0);
    });
});

// The PBWG of the fake data: admitted on day -45, came back on day -31 and
// was then planned on day -3, every 14 days. The assistance forms of the
// breastfeeding women don't give the interval.
describe('nextVisitDateOf', () => {
    const planned = (values: any) => nextVisitDateOf({ values });

    it('takes the date changed on the visit over the one planned before', () => {
        expect(
            planned({
                next_visit__date__: day(-3),
                new_next_visit__date__: day(10),
            }),
        ).toBe(timeStampToDate(day(10)));
        expect(
            planned({
                next_visit_date__date__: day(-3),
                new_next_visit_date__date__: day(10),
            }),
        ).toBe(timeStampToDate(day(10)));
    });

    it('falls back to the planned date when the changed one is empty', () => {
        expect(
            planned({
                new_next_visit__date__: '',
                next_visit__date__: day(-3),
            }),
        ).toBe(timeStampToDate(day(-3)));
    });

    it('is empty when no date is planned', () => {
        expect(planned({ next_visit_date__date__: '' })).toBe('');
    });
});

describe('defaulterCases with a changed next visit', () => {
    const followUp = (values: any) =>
        visit('wfp_coda_pbwg_assistance_followup', -10, {
            program: 'TSFP',
            ...values,
        });
    const counterOf = (values: any) =>
        defaulterCases(
            [{ id: 'woman', visits: [followUp(values)] }],
            new Date(day(-30)),
            new Date(day(1)),
            'TSFP',
        )[0]?.counter ?? 0;

    it('waits for the changed date', () => {
        expect(
            counterOf({
                next_visit__date__: day(-3),
                new_next_visit__date__: day(4),
            }),
        ).toBe(0);
    });

    it('counts the changed date once missed', () => {
        expect(
            counterOf({
                next_visit__date__: day(4),
                new_next_visit__date__: day(-3),
            }),
        ).toBe(1);
    });

    it('exits the absentee on the day of the missed visit', () => {
        const [absentee] = defaulterCases(
            [
                {
                    id: 'woman',
                    visits: [
                        followUp({
                            next_visit__date__: day(-10),
                            new_next_visit__date__: day(-3),
                        }),
                    ],
                },
            ],
            new Date(day(-30)),
            new Date(day(1)),
            'TSFP',
        );
        expect(absentee.exitDate).toBe(timeStampToDate(day(-3)));
    });

    it('counts the planned date when the changed one is empty', () => {
        expect(
            counterOf({
                next_visit__date__: day(-3),
                new_next_visit__date__: '',
            }),
        ).toBe(1);
    });
});

describe('defaulterCases for PBWG', () => {
    const anthro = (formFormId: string, createdOn: number) =>
        visit(formFormId, createdOn, { program: 'TSFP' });
    const pbwgAssistance = (
        formFormId: string,
        createdOn: number,
        nextOn: number,
        values: any = {},
    ) =>
        visit(formFormId, createdOn, {
            program: 'TSFP',
            new_next_visit__date__: day(nextOn),
            ...values,
        });

    const woman = (lactating: boolean, today: number) => [
        anthro('wfp_coda_pbwg_anthropometric', -45 - today),
        pbwgAssistance(
            'wfp_coda_pbwg_assistance',
            -45 - today,
            -31 - today,
            lactating ? {} : { next_visit_days: 14 },
        ),
        anthro(
            lactating
                ? 'wfp_coda_pbwg_luctating_followup_anthro'
                : 'wfp_coda_pbwg_followup_anthro',
            -31 - today,
        ),
        pbwgAssistance(
            'wfp_coda_pbwg_assistance_followup',
            -31 - today,
            -3 - today,
        ),
    ];

    // `today` days later than the day the fake data is looked at.
    const counterOn = (lactating: boolean, today: number) =>
        defaulterCases(
            [{ id: 'woman', visits: woman(lactating, today) }],
            new Date(day(-60)),
            new Date(day(1)),
            'TSFP',
        )[0]?.counter ?? 0;

    it.each([
        ['pregnant', false],
        ['breastfeeding', true],
    ])('keeps the %s woman who came to her visits', (_, lactating) => {
        // Day -3 is still ahead of her: 11 days earlier.
        expect(counterOn(lactating as boolean, -11)).toBe(0);
    });

    it.each([
        ['pregnant', false],
        ['breastfeeding', true],
    ])(
        'counts the %s woman absent once her planned visit is missed',
        (_, lactating) => {
            expect(counterOn(lactating as boolean, 0)).toBe(1);
        },
    );

    it.each([
        ['pregnant', false],
        ['breastfeeding', true],
    ])(
        'counts the %s woman a defaulter once the next visit is missed too',
        (_, lactating) => {
            // 14 days after day -3: the visit after is missed too.
            expect(counterOn(lactating as boolean, 12)).toBe(2);
        },
    );
});

// A woman admitted on 13 Sep and followed up on 27 Sep, planned back on
// 25 Oct: she misses it (absent), then misses the visit 14 days later, on
// 8 Nov, too (defaulter). The breastfeeding women's forms don't give the
// interval: TSFP's 14 days apply.
describe('defaulters of a period, wherever the first missed visit fell', () => {
    const at = (formFormId: string, date: string, values: any = {}) => ({
        formFormId,
        createdAt: `${date}T09:00:00.000Z`,
        values: { program: 'TSFP', visit_date: date, ...values },
    });
    const woman = (physiology: string, visits: Array<any> = []) => {
        const lactating = physiology === 'breastfeeding';
        return {
            id: 'woman',
            entityTypeName: 'PBWG',
            profile: {
                createdAt: '2025-09-13T08:00:00.000Z',
                values: { physiology_status: physiology, age__int__: 25 },
            },
            visits: [
                at('wfp_coda_pbwg_anthropometric', '2025-09-13', {
                    admission_type: 'new_case',
                }),
                at('wfp_coda_pbwg_assistance', '2025-09-13', {
                    next_visit__date__: '2025-09-27',
                }),
                at(
                    lactating
                        ? 'wfp_coda_pbwg_luctating_followup_anthro'
                        : 'wfp_coda_pbwg_followup_anthro',
                    '2025-09-27',
                ),
                at('wfp_coda_pbwg_assistance_followup', '2025-09-27', {
                    next_visit__date__: '2025-10-25',
                    ...(lactating ? {} : { next_visit_days: 14 }),
                }),
                ...visits,
            ],
        };
    };

    // The reports of the period, from the entities the app gives them.
    const reports = (beneficiary: any, start: string, end: string) => {
        const startDate = new Date(`${start}T00:00:00`);
        const endDate = new Date(`${end}T23:59:59`);
        const entities = entitiesWithVisits([beneficiary], startDate, endDate);
        const [register] = eRegister(
            entities,
            'TSFP',
            startDate,
            endDate,
            'PBWG',
        );
        // The main report's Discharges, [pregnant, breastfeeding] over 19.
        const discharges = (key: string) =>
            categoryWithData(
                entities,
                'TSFP',
                'Discharges',
                startDate,
                endDate,
                'PBWG',
            ).find((row: any) => row.key === key).over19;
        return {
            eRegister: register?.exit_type
                ? `${register.exit_type} ${register.exitDate.slice(0, 10)}`
                : '',
            followUp: agregatedBeneficiaryFolloWup(
                'TSFP',
                entities,
                startDate,
                endDate,
                'PBWG',
            ).map((row: any) => row.status),
            absentees: discharges('absentees'),
            defaulters: discharges('defaulter'),
        };
    };

    describe.each([
        ['pregnant', [1, 0]],
        ['breastfeeding', [0, 1]],
    ])('the %s woman', (physiology, counted) => {
        it('is absent in October, on the day of the missed visit', () => {
            expect(
                reports(woman(physiology), '2025-10-01', '2025-10-31'),
            ).toEqual({
                eRegister: 'absentees 2025-10-25',
                followUp: ['absentees'],
                absentees: counted,
                defaulters: [0, 0],
            });
        });

        it('is still absent after the missed visit, until the visit after it', () => {
            expect(
                reports(woman(physiology), '2025-10-26', '2025-11-07'),
            ).toEqual({
                eRegister: 'absentees 2025-10-25',
                followUp: ['absentees'],
                absentees: counted,
                defaulters: [0, 0],
            });
        });

        it('defaults in November, though she missed her first visit in October', () => {
            expect(
                reports(woman(physiology), '2025-11-01', '2025-11-30'),
            ).toEqual({
                eRegister: 'defaulters 2025-11-08',
                followUp: ['defaulters'],
                absentees: [0, 0],
                defaulters: counted,
            });
        });

        it('defaults over October and November together', () => {
            expect(
                reports(woman(physiology), '2025-10-01', '2025-11-30'),
            ).toEqual({
                eRegister: 'defaulters 2025-11-08',
                followUp: ['defaulters'],
                absentees: [0, 0],
                defaulters: counted,
            });
        });
    });

    it('does not count her in November when she came back in October', () => {
        const cameBack = woman('pregnant', [
            at('wfp_coda_pbwg_followup_anthro', '2025-10-28'),
        ]);
        expect(reports(cameBack, '2025-11-01', '2025-11-30')).toMatchObject({
            eRegister: '',
            followUp: [],
            defaulters: [0, 0],
        });
    });

    it('keeps her a defaulter in November when she comes back after it', () => {
        const backInDecember = woman('pregnant', [
            at('wfp_coda_pbwg_followup_anthro', '2025-12-03'),
        ]);
        expect(
            reports(backInDecember, '2025-11-01', '2025-11-30'),
        ).toMatchObject({
            eRegister: 'defaulters 2025-11-08',
            defaulters: [1, 0],
        });
    });

    // Like entity 4030 (QA Bangladesh): the follow-up of 27 Sep plans her
    // back on 25 Oct, but she leaves the program on it, for another reason.
    const withFollowUp = (beneficiary: any, values: any) => ({
        ...beneficiary,
        visits: beneficiary.visits.map((visit: any) =>
            visit.formFormId === 'wfp_coda_pbwg_followup_anthro'
                ? { ...visit, values: { ...visit.values, ...values } }
                : visit,
        ),
    });
    const leaving = withFollowUp(woman('pregnant'), {
        _new_is_exiting: '1',
        _cal_reasons_for_not_continuing: 'Other',
    });

    it('exits her with the reason she gave when she leaves the program', () => {
        expect(reports(leaving, '2025-09-01', '2025-09-30')).toMatchObject({
            eRegister: 'other 2025-09-27',
            followUp: [],
        });
    });

    it('counts her in the Other row of the Other Exits', () => {
        const startDate = new Date('2025-09-01T00:00:00');
        const endDate = new Date('2025-09-30T23:59:59');
        const otherExits = categoryWithData(
            entitiesWithVisits([leaving], startDate, endDate),
            'TSFP',
            'Other Exits',
            startDate,
            endDate,
            'PBWG',
        );
        const over19 = (key: string) =>
            otherExits.find((row: any) => row.key === key).over19;
        // [pregnant, breastfeeding]
        expect(over19('other')).toEqual([1, 0]);
        expect(over19('transferredout')).toEqual([0, 0]);
    });

    it.each([
        ['October', '2025-10-01', '2025-10-31'],
        ['November', '2025-11-01', '2025-11-30'],
    ])(
        'does not count her absent or a defaulter in %s once she left',
        (_, start, end) => {
            expect(reports(leaving, start, end)).toEqual({
                eRegister: '',
                followUp: [],
                absentees: [0, 0],
                defaulters: [0, 0],
            });
        },
    );

    it('ignores the reason the form calculates when she continues', () => {
        // `_cal_reasons_for_not_continuing` is 'Other' on every visit.
        const continuing = withFollowUp(woman('pregnant'), {
            _new_is_exiting: '0',
            _cal_reasons_for_not_continuing: 'Other',
        });
        expect(reports(continuing, '2025-10-01', '2025-10-31')).toMatchObject({
            eRegister: 'absentees 2025-10-25',
            absentees: [1, 0],
        });
    });

    it('is only absent in November while her second visit is ahead', () => {
        // Planned back on 25 Nov: the visit after falls on 9 Dec.
        const plannedLater = woman('pregnant', [
            at('wfp_coda_pbwg_followup_anthro', '2025-10-28'),
            at('wfp_coda_pbwg_assistance_followup', '2025-10-28', {
                next_visit__date__: '2025-11-25',
                next_visit_days: 14,
            }),
        ]);
        expect(reports(plannedLater, '2025-11-01', '2025-11-30')).toMatchObject(
            {
                eRegister: 'absentees 2025-11-25',
                absentees: [1, 0],
                defaulters: [0, 0],
            },
        );
    });
});

describe('exitReasonOf', () => {
    it('reads `reason_not_continue`, whatever its spelling', () => {
        expect(exitReasonOf({ reason_not_continue: 'death' })).toBe('death');
        expect(exitReasonOf({ reason_not_continue: 'transferred_out' })).toBe(
            'transferredout',
        );
        expect(
            exitReasonOf({ reason_not_continue: 'dismissed_due_to_cheating' }),
        ).toBe('dismissalduetocheating');
        expect(exitReasonOf({ reason_not_continue: 'voluntary' })).toBe(
            'voluntarywithdrawal',
        );
    });

    it('reads `reasons_not_continuing` of the child TSFP follow-up', () => {
        expect(
            exitReasonOf({ reasons_not_continuing: 'dismissedduetocheating' }),
        ).toBe('dismissalduetocheating');
        expect(exitReasonOf({ reasons_not_continuing: 'transferredout' })).toBe(
            'transferredout',
        );
    });

    it.each([
        ['Transferred out', 'transferredout'],
        ['Voluntary with-drawal', 'voluntarywithdrawal'],
        ['Dismissal due to cheating', 'dismissalduetocheating'],
        ['Other', 'other'],
    ])(
        'reads `_cal_reasons_for_not_continuing` (%s) on a visit leaving the program',
        (label, reason) => {
            expect(
                exitReasonOf({
                    _new_is_exiting: '1',
                    _cal_reasons_for_not_continuing: label,
                }),
            ).toBe(reason);
            expect(
                exitReasonOf({
                    continuing_at_facility: 'no',
                    _cal_reasons_for_not_continuing: label,
                }),
            ).toBe(reason);
        },
    );

    it('is empty while the beneficiary continues', () => {
        expect(exitReasonOf({})).toBe('');
        expect(
            exitReasonOf({
                _new_is_exiting: '0',
                continuing_at_facility: 'yes',
                _cal_reasons_for_not_continuing: 'Other',
            }),
        ).toBe('');
    });
});

describe('secondVisitDateOf', () => {
    const planned = (values: any) =>
        timeStampToDate(
            secondVisitDateOf({
                values: { next_visit__date__: '2025-10-25', ...values },
            }),
        );

    it('adds the interval the visit planned', () => {
        expect(planned({ program: 'TSFP', next_visit_days: 28 })).toBe(
            timeStampToDate('2025-11-22'),
        );
    });

    it("adds the programme's interval when the visit gives none", () => {
        expect(planned({ program: 'TSFP' })).toBe(
            timeStampToDate('2025-11-08'),
        );
        expect(planned({ program: 'OTP' })).toBe(timeStampToDate('2025-11-01'));
    });

    it('is the next visit itself for a programme without defaulters', () => {
        expect(planned({ _programme: 'BSFP' })).toBe(
            timeStampToDate('2025-10-25'),
        );
    });

    it('is empty when no visit is planned', () => {
        expect(secondVisitDateOf({ values: {} })).toBe('');
    });
});

describe('South Sudan eRegister', () => {
    const reportKeys = (entityType: string, program: string) =>
        reportConfig
            .find(option => option.key === entityType)
            ?.programs?.find(option => option.key === program)
            ?.reportOptions?.map(option => option.key);

    it('is not offered for BSFP and NSEP', () => {
        expect(reportKeys('Child Under 5', 'BSFP')).not.toContain(
            'BSFP_eRegister',
        );
        expect(reportKeys('Child Under 5', 'NSEP')).not.toContain(
            'NSEP_eRegister',
        );
        expect(reportKeys('PBWG', 'BSFP')).not.toContain('PBWG_BSFP_eRegister');
        expect(reportKeys('Child Under 5', 'TSFP')).toContain('TSFP_eRegister');
    });
});
