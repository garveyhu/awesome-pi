import type {ExtensionAPI} from '@earendil-works/pi-coding-agent';
import imagePaste from '../../../runtime/node_modules/pi-image-paste/src/index.ts';
import {createSafeImagePasteAPI} from './policy.js';

export default function paste(pi: ExtensionAPI) {
  imagePaste(createSafeImagePasteAPI(pi));
}
