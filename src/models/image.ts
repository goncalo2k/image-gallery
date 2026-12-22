export interface Image {
    id?: string;
    name: string;
    createdAt?: string;
    description: string;
    contentType: string;
    hidden?: boolean;
    file: File;
}