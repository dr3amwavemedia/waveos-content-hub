const TYPE = "application/x-waveos-carousel-slide";

export function startCarouselDrag(transfer: DataTransfer, id: string) {
  transfer.effectAllowed = "move";
  transfer.setData(TYPE, id);
}

export function isCarouselDrag(transfer: DataTransfer) {
  return Array.from(transfer.types).includes(TYPE);
}

export function carouselDragSource(transfer: DataTransfer, ids: readonly string[]) {
  return ids.indexOf(transfer.getData(TYPE));
}
