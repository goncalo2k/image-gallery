import type { Image } from "../models/image";
import type { ImageUploadFileRequest, ImageUploadUrlRequest } from "../models/image-requests";
import { normalizeStackName } from "./utils";

export class ImageMapper {

    mapRowToPartialImage(row: Record<string, unknown>): Partial<Image> {
        return {
            id: row.id,
            name: row.name,
            description: row.description,
            contentType: row.content_type,
            createdAt: row.created_at,
            hidden: row.hidden === 1,
            stack: row.stack ?? undefined,
            stackPosition: row.stack_position ?? undefined,
            rotation: row.rotation ?? 0,
            takenOn: row.taken_on ?? undefined,
            location: row.location ?? undefined,
        } as Partial<Image>
    }
    mapFormDataToImageUploadFileRequest(formData: FormData): ImageUploadFileRequest {
        return {
            name: formData.get('name'),
            file: formData.get('file'),
            description: formData.get('description'),
            hidden: formData.get('hidden') === 'true',
            stack: normalizeStackName(formData.get('stack'))
        } as ImageUploadFileRequest;
    }

    mapFormDataToImageUploadUrlRequest(formData: FormData): ImageUploadUrlRequest {
        return {
            name: formData.get('name'),
            fileUrl: formData.get('fileUrl'),
            description: formData.get('description')
        } as ImageUploadUrlRequest;
    }

    mapImageUploadUrlRequestToImageUploadFileRequest(request: ImageUploadUrlRequest, file: File): ImageUploadFileRequest {
        return { file, name: request.name ? request.name.toLowerCase() : undefined, description: request.description };
    }

    mapImageMetadataToImage(imageRequest: ImageUploadFileRequest, imageName: string, id: string, imageDescription: string): Image {
        return {
            id,
            name: imageName,
            description: imageDescription,
            contentType: imageRequest.file.type,
            hidden: imageRequest.hidden ?? false,
            stack: imageRequest.stack,
            file: imageRequest.file,
        } as Image;
    }

    mapImageToPartialImage(image: Image): Partial<Image> {
        return {
            id: image.id, name: image.name, description: image.description, contentType: image.contentType, createdAt: image.createdAt, hidden: image.hidden ?? false, stack: image.stack, rotation: image.rotation ?? 0
        } as Partial<Image>;
    }
}
