const blockTags = new Set(['DIV', 'P', 'H2', 'H3', 'UL', 'OL']);

export function pagedEditor(root) {
  const fragments = new WeakMap();
  const editors = () => [...root.querySelectorAll('.editor')];
  const sheetOf = editor => editor.parentElement;
  const limit = page => page.clientHeight;
  const overflowing = page => page.scrollHeight > limit(page) + 1;
  const currentSelection = () => window.getSelection();

  function addPage() {
    const sheet = document.createElement('article');
    sheet.className = 'sheet';
    const page = document.createElement('div');
    page.className = 'editor';
    page.contentEditable = 'true';
    page.spellcheck = true;
    page.setAttribute('role', 'textbox');
    page.setAttribute('aria-multiline', 'true');
    sheet.append(page);
    root.append(sheet);
    return page;
  }

  function pageAfter(page) {
    const sibling = sheetOf(page).nextElementSibling;
    return sibling ? sibling.firstElementChild : addPage();
  }

  function labels() {
    editors().forEach((page, index) => {
      page.setAttribute('aria-label', index ? 'Document content, page ' + (index + 1) : 'Document content');
      sheetOf(page).setAttribute('aria-label', 'Page ' + (index + 1));
    });
  }

  function containingPage(node) {
    return (node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement)?.closest('.editor');
  }

  function focusPage() {
    return containingPage(currentSelection().focusNode) ?? editors()[0];
  }

  function placeCaret(block, end) {
    const page = containingPage(block);
    if (!page) return;
    page.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(block);
    range.collapse(!end);
    currentSelection().removeAllRanges();
    currentSelection().addRange(range);
    sheetOf(page).scrollIntoView({ block: 'nearest' });
  }

  function textBlocks(page) {
    let group;
    for (const node of [...page.childNodes]) {
      if (blockTags.has(node.tagName)) {
        group = undefined;
        continue;
      }
      if (!group) {
        group = document.createElement('div');
        page.insertBefore(group, node);
      }
      group.append(node);
    }
  }

  function markSelection() {
    const selected = currentSelection();
    if (!selected.rangeCount) return null;
    const range = selected.getRangeAt(0);
    const from = containingPage(range.startContainer);
    const to = containingPage(range.endContainer);
    if (!from || !to || !root.contains(from) || !root.contains(to) || !root.contains(document.activeElement)) return null;
    function mark(edge, page, atStart) {
      const marker = document.createElement('span');
      marker.hidden = true;
      if (edge.startContainer === page && page.childNodes.length) {
        const next = page.childNodes[edge.startOffset];
        const adjacent = atStart ? next ?? page.lastChild : next?.previousSibling ?? page.lastChild;
        if (blockTags.has(adjacent?.tagName)) {
          const leaf = adjacent.matches('ul, ol') && adjacent.children.length
            ? (atStart && next ? adjacent.firstElementChild : adjacent.lastElementChild) : adjacent;
          if (atStart && next) leaf.prepend(marker);
          else leaf.append(marker);
          return marker;
        }
      }
      edge.insertNode(marker);
      return marker;
    }
    let end;
    if (!range.collapsed) {
      const edge = range.cloneRange();
      edge.collapse(false);
      end = mark(edge, to, false);
    }
    const edge = range.cloneRange();
    edge.collapse(true);
    return { start: mark(edge, from, true), end, from };
  }

  function restoreSelection(marked) {
    if (!marked) return;
    const { start, end, from } = marked;
    const page = containingPage(start);
    if (!page) {
      start.remove();
      end?.remove();
      return;
    }
    page.focus({ preventScroll: true });
    const range = document.createRange();
    range.setStartBefore(start);
    if (end?.isConnected) range.setEndBefore(end);
    else range.collapse(true);
    start.remove();
    end?.remove();
    currentSelection().removeAllRanges();
    currentSelection().addRange(range);
    if (page !== from) sheetOf(page).scrollIntoView({ block: 'nearest' });
  }

  function splitPoint(block, bottom) {
    const items = block.matches('ul, ol') ? [...block.children] : [];
    const firstOverflow = items.findIndex(item => item.getBoundingClientRect().bottom > bottom);
    if (firstOverflow > 0) return { node: block, offset: [...block.childNodes].indexOf(items[firstOverflow]) };
    const parts = [];
    let length = 0;
    function collect(node) {
      if (node.nodeType === Node.TEXT_NODE && node.length) {
        parts.push({ node, start: length, end: length + node.length });
        length += node.length;
      } else if (node.nodeName === 'BR') {
        parts.push({ node, start: length, end: length + 1 });
        length++;
      } else {
        for (const child of node.childNodes) collect(child);
      }
    }
    collect(firstOverflow === 0 ? items[0] : block);
    if (length < 2) return null;
    function point(unit) {
      const part = parts.find(entry => entry.end >= unit);
      if (part.node.nodeName !== 'BR') return { node: part.node, offset: unit - part.start };
      const parent = part.node.parentNode;
      return { node: parent, offset: [...parent.childNodes].indexOf(part.node) + 1 };
    }
    const prefix = document.createRange();
    prefix.selectNodeContents(block);
    let lo = 1;
    let hi = length - 1;
    let best = 0;
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      const at = point(mid);
      prefix.setEnd(at.node, at.offset);
      const bounds = prefix.getBoundingClientRect();
      if (bounds.height && bounds.bottom <= bottom) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (!best) return null;
    const at = point(best);
    if (at.node.nodeType === Node.TEXT_NODE && /[\uDC00-\uDFFF]/.test(at.node.data[at.offset] ?? '')) at.offset--;
    return at.offset ? at : null;
  }

  function splitBlock(block, page) {
    const bottom = page.getBoundingClientRect().top + limit(page) - (parseFloat(getComputedStyle(block).marginBottom) || 0) - 1;
    if (block.getBoundingClientRect().top >= bottom) return null;
    const point = splitPoint(block, bottom);
    if (!point) return null;
    const list = block.matches('ul, ol');
    const joinFirst = list && point.node !== block;
    const trailing = document.createRange();
    trailing.selectNodeContents(block);
    trailing.setStart(point.node, point.offset);
    const rest = block.cloneNode(false);
    rest.removeAttribute('start');
    rest.append(trailing.extractContents());
    const group = fragments.get(block)?.group ?? {};
    if (!fragments.has(block)) fragments.set(block, { group, joinFirst: false });
    fragments.set(rest, { group, joinFirst });
    return rest;
  }

  function removeEmptyPages() {
    for (const page of editors().slice(1)) {
      if (!page.childNodes.length) sheetOf(page).remove();
    }
  }

  function cleanupLists() {
    const sequence = new Map();
    for (const page of editors()) {
      for (const list of page.querySelectorAll(':scope > ol')) {
        const data = fragments.get(list);
        if (!data) continue;
        const start = (sequence.get(data.group) ?? 1) - (data.joinFirst ? 1 : 0);
        list.start = start;
        sequence.set(data.group, start + list.children.length);
      }
    }
  }

  function mergeFragment(previous, fragment, joinFirst) {
    if (joinFirst && previous.lastElementChild && fragment.firstElementChild) {
      previous.lastElementChild.append(...fragment.firstElementChild.childNodes);
      fragment.firstElementChild.remove();
    }
    previous.append(...fragment.childNodes);
  }

  function joinAdjacentFragments(page) {
    let previous = null;
    for (const node of [...page.children]) {
      const info = fragments.get(node);
      if (info && previous && fragments.get(previous)?.group === info.group) {
        mergeFragment(previous, node, info.joinFirst);
        node.remove();
      } else {
        previous = node;
      }
    }
  }

  function reflow() {
    if (!root.getClientRects().length) return;
    const first = editors()[0] ?? addPage();
    if (!sheetOf(first).nextElementSibling && !overflowing(first)) return;
    const marked = markSelection();
    editors().forEach(textBlocks);
    for (let page = first; page; page = sheetOf(page).nextElementSibling?.firstElementChild) {
      let movedForward = false;
      while (overflowing(page)) {
        const last = page.lastElementChild;
        if (!last) break;
        const rest = splitBlock(last, page);
        if (!rest && last === page.firstChild) break;
        pageAfter(page).prepend(rest ?? last);
        movedForward = true;
      }
      let next = sheetOf(page).nextElementSibling?.firstElementChild;
      if (!movedForward && !overflowing(page)) {
        while (next) {
          const child = next.firstChild;
          if (!child) {
            sheetOf(next).remove();
            next = sheetOf(page).nextElementSibling?.firstElementChild;
            continue;
          }
          page.append(child);
          if (overflowing(page)) {
            const rest = splitBlock(child, page);
            next.prepend(rest ?? child);
            break;
          }
        }
      }
    }
    editors().forEach(joinAdjacentFragments);
    restoreSelection(marked);
    removeEmptyPages();
    cleanupLists();
    labels();
  }

  function contentNodes() {
    const nodes = [];
    let group;
    for (const page of editors()) {
      for (const node of page.childNodes) {
        const info = fragments.get(node);
        if (!info) {
          group = undefined;
          nodes.push(node);
          continue;
        }
        const clone = node.cloneNode(true);
        clone.removeAttribute('start');
        if (group !== info.group) {
          group = info.group;
          nodes.push(clone);
        } else {
          const previous = nodes.at(-1);
          mergeFragment(previous, clone, info.joinFirst);
        }
      }
    }
    return nodes;
  }

  function edge(event) {
    const backward = ['Backspace', 'ArrowLeft'].includes(event.key);
    if (!backward && !['Delete', 'ArrowRight'].includes(event.key)) return false;
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return false;
    const selection = currentSelection();
    if (!selection.isCollapsed || !selection.rangeCount) return false;
    const page = containingPage(selection.anchorNode);
    if (!page || !root.contains(page)) return false;
    const sibling = backward ? sheetOf(page).previousElementSibling : sheetOf(page).nextElementSibling;
    if (!sibling) return false;
    const other = sibling.firstElementChild;
    const check = document.createRange();
    check.selectNodeContents(page);
    if (backward) check.setEnd(selection.anchorNode, selection.anchorOffset);
    else check.setStart(selection.anchorNode, selection.anchorOffset);
    const outside = check.cloneContents();
    if (outside.textContent || outside.querySelector('br')) return false;
    event.preventDefault();
    if (event.key.startsWith('Arrow')) {
      placeCaret(backward ? other.lastChild ?? other : other.firstChild ?? other, backward);
      return false;
    }
    const left = backward ? other : page;
    const right = backward ? page : other;
    textBlocks(left);
    textBlocks(right);
    const before = left.lastChild;
    const after = right.firstChild;
    if (!after) return false;
    if (!after.textContent && after.querySelectorAll('br').length <= 1) {
      after.remove();
      placeCaret(before ?? left, true);
    } else {
      left.append(after);
      placeCaret(before ?? left, Boolean(before));
      if (before) document.execCommand('forwardDelete');
    }
    reflow();
    return true;
  }

  function reset(nodes) {
    root.replaceChildren();
    addPage().append(...nodes);
    labels();
    reflow();
  }

  return { reset, contentNodes, reflow, focusPage, edge };
}
