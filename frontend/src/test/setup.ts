// jsdom does not implement the modal dialog API.
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
  this.open = true;
};

HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
  this.open = false;
};

// jsdom does not implement scrolling.
Element.prototype.scrollIntoView = function scrollIntoView() {};

// jsdom does not implement animations. This one finishes right away.
Element.prototype.animate = function animate() {
  const animation = { onfinish: null as (() => void) | null, cancel() {} };
  queueMicrotask(() => animation.onfinish?.());
  return animation as unknown as Animation;
};
