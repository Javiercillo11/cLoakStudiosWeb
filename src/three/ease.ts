import gsap from 'gsap';
import { CustomEase } from 'gsap/CustomEase';

gsap.registerPlugin(CustomEase);
/** Curva de marca. */
export const EASE = CustomEase.create('brand', '.22,1,.36,1');
