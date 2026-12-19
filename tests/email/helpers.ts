// Emoji: pictographs, dingbats, symbols and variation selector 16. Plain typography (·, –, ©) is fine.
export const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/u;
export const SIGN_OFF_RE = /(mvh|med vänliga hälsningar)[\s,.]*(<[^>]+>\s*)*kundservice/i;
