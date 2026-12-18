import Form from './Form';

interface Entity {
    readonly id: string;
    readonly entityTypeId: string;
    readonly entityTypeName: string;
    readonly profile?: Form;
    readonly visits: Array<Form>;
    readonly allVisits?: Array<Form>;
}

export default Entity;
