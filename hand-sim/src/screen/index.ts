import { PhoneOS } from './os.ts';
import { HomeApp } from './apps/home.ts';
import { BrowseApp, PhotosApp } from './apps/content.ts';
import { NotesApp } from './apps/notes.ts';
import { CameraApp, MusicApp, PhoneApp, SettingsApp } from './apps/utility.ts';

export * from './os.ts';

export function createPhoneOS(canvas: HTMLCanvasElement) {
  return new PhoneOS(canvas, (os) => [
    new HomeApp(os),
    new BrowseApp(os),
    new PhotosApp(os),
    new NotesApp(os),
    new CameraApp(os),
    new MusicApp(os),
    new SettingsApp(os),
    new PhoneApp(os),
  ]);
}
