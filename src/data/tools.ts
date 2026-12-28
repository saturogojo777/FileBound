export interface ToolDef {
  slug: string;
  numeral: string;
  name: string;
  tagline: string;
  description: string;
  /** Native APK variant of `description` when it mentions the browser. */
  nativeDescription?: string;
  href: string;
  metaDescription: string;
}

export const tools: ToolDef[] = [
  {
    slug: 'compress',
    numeral: '01',
    name: 'Compress PDF',
    tagline: 'Make it smaller',
    description:
      'Shrink a PDF for email or upload — real image recompression, right in your browser.',
    nativeDescription:
      'Shrink a PDF for email or upload — real image recompression, right on this device.',
    href: '/compress/',
    metaDescription:
      'Compress a PDF free, in your browser. Real image downsampling at Screen, eBook, Print or Prepress quality. No upload, no sign-up.',
  },
  {
    slug: 'merge',
    numeral: '02',
    name: 'Merge PDF',
    tagline: 'Bind files together',
    description: 'Combine several PDFs into one document, in the order you choose.',
    href: '/merge/',
    metaDescription:
      'Merge multiple PDFs into one — free, unlimited, and entirely on your device. Nothing is uploaded.',
  },
  {
    slug: 'split',
    numeral: '03',
    name: 'Split PDF',
    tagline: 'Pull pages out',
    description: 'Extract page ranges — or every page — as clean, separate PDFs.',
    href: '/split/',
    metaDescription:
      'Split a PDF by page ranges or extract every page. Free and 100% in your browser — no uploads.',
  },
  {
    slug: 'images-to-pdf',
    numeral: '04',
    name: 'Images to PDF',
    tagline: 'Photos into pages',
    description:
      'Turn JPG, PNG or WebP images into a tidy PDF on A4, Letter, or fit-to-image pages.',
    href: '/images-to-pdf/',
    metaDescription:
      'Convert images to PDF free in your browser. A4, Letter or fit-to-image layout. No upload, no watermark.',
  },
  {
    slug: 'watermark',
    numeral: '05',
    name: 'Watermark',
    tagline: 'Stamp every page',
    description: 'Lay a text or image watermark across your pages — diagonal, centred, or tiled.',
    href: '/watermark/',
    metaDescription:
      'Add a text or image watermark to a PDF, free and on-device. Angle, opacity, size and colour controls.',
  },
  {
    slug: 'protect',
    numeral: '06',
    name: 'Protect & Unlock',
    tagline: 'Passwords, locally',
    description:
      'Add an AES-256 open password — or remove one you know — without your file ever leaving the device.',
    href: '/protect/',
    metaDescription:
      'Password-protect a PDF with AES-256, or unlock one you have the password for. Done locally; passwords never travel.',
  },
  {
    slug: 'rotate-reorder',
    numeral: '07',
    name: 'Rotate & Reorder',
    tagline: 'Arrange the pages',
    description:
      'See every page as a thumbnail. Drag to reorder, rotate the strays, delete or extract pages.',
    href: '/rotate-reorder/',
    metaDescription:
      'Rotate, reorder, delete and extract PDF pages visually. Free, browser-based, no uploads.',
  },
  {
    slug: 'ocr',
    numeral: '08',
    name: 'OCR',
    tagline: 'Scans become text',
    description:
      'Make scanned pages searchable: recognise the text and add a hidden, selectable text layer.',
    href: '/ocr/',
    metaDescription:
      'OCR a scanned PDF in your browser — searchable text layer plus plain-text export. Free, no upload, English at launch.',
  },
];
