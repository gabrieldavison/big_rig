import type { ImportedArtwork } from '../state/editorState';

/**
 * Insert the DOMPurify-cleaned SVG as a nested `<svg>` inside the editor-owned
 * artboard SVG. The nested root keeps its own viewBox/contents, while width,
 * height, x, and y are set to the working viewBox so it maps 1:1 onto the mesh
 * overlay's user coordinates. Overflow is forced visible so deformed geometry
 * can leave the source viewport instead of being clipped at the old page edge.
 *
 * This changes rendering attributes on an imported clone only. `canonicalSource`
 * and the original file are never mutated.
 */
export function mountArtwork(
  container: SVGGElement,
  artwork: ImportedArtwork,
  options: { testId?: string } = {},
): SVGSVGElement {
  const svgDocument = new DOMParser().parseFromString(
    artwork.domSafeSource,
    'image/svg+xml',
  );
  const parseError = svgDocument.querySelector('parsererror');
  if (parseError !== null) {
    throw new Error(
      `The sanitized SVG could not be mounted: ${parseError.textContent?.trim() || 'invalid XML'}.`,
    );
  }

  const root = svgDocument.documentElement;
  if (!root || root.localName.toLowerCase() !== 'svg') {
    throw new Error('The sanitized SVG has no <svg> root element.');
  }

  const viewBox = artwork.workingViewBox;
  root.setAttribute('viewBox', `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`);
  root.setAttribute('x', String(viewBox.x));
  root.setAttribute('y', String(viewBox.y));
  root.setAttribute('width', String(viewBox.width));
  root.setAttribute('height', String(viewBox.height));
  root.setAttribute('preserveAspectRatio', artwork.preserveAspectRatio);
  // The artwork viewport is still the source viewBox, but it must not clip
  // warped paths to that original rectangle. Inline style beats any preserved
  // `style="overflow: hidden"` from the imported document.
  root.setAttribute('overflow', 'visible');
  root.style.overflow = 'visible';
  root.setAttribute('data-testid', options.testId ?? 'artwork-root');

  const mounted = document.importNode(root, true) as unknown as SVGSVGElement;
  container.replaceChildren(mounted);
  return mounted;
}

export function clearArtwork(container: SVGGElement): void {
  container.replaceChildren();
}
