/** Degrees clockwise. */
export type Rotation = 0 | 90 | 180 | 270;

export interface Image {
    id?: string;
    name: string;
    createdAt?: string;
    description: string;
    contentType: string;
    hidden?: boolean;
    stack?: string;
    /** Place within the stack, from 0. Unset until the stack is put in order. */
    stackPosition?: number;
    rotation?: Rotation;
    file: File;
}