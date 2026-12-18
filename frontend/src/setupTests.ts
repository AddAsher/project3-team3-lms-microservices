import '@testing-library/jest-dom';
import { TextEncoder, TextDecoder } from 'util';

// react-router v7 needs TextEncoder/TextDecoder, which jsdom doesn't provide.
Object.assign(globalThis, { TextEncoder, TextDecoder });
