// Test/dev helper: registers the editor string and icon catalogues without
// importing the whole editor install graph. Production registers them from
// installEditor (src/app/editor/installs.ts).
import '@/ui/icons/editorIcons'; // registers its icons on import
import { editorStrings } from './editor';
import { registerStrings } from './t';

registerStrings(editorStrings);
