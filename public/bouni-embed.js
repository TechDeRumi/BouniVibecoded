(function () {
  if (window.BouniCall && window.BouniCall.__initialized) return;

  const INITIAL_SCRIPT = document.currentScript || document.querySelector('script[data-bouni-key]');
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const BLOCKED_CLICK_WORDS = /\b(delete|remove|destroy|drop|pay|payment|purchase|buy\s+now|checkout|confirm\s+order|transfer|logout|sign\s+out|unsubscribe|cancel\s+account)\b/i;

  function sanitizeHexColor(raw) {
    return typeof raw === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(raw.trim())
      ? raw.trim()
      : '#2563EB';
  }

  function isSafeHttpUrl(raw) {
    if (typeof raw !== 'string') return false;
    try {
      const u = new URL(raw, window.location.origin);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }

  function sanitizeFileName(raw) {
    return String(raw || 'bouni-file.txt')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 80) || 'bouni-file.txt';
  }

  function createSvgIcon(paths, size, strokeColor, strokeWidth) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', String(size || 18));
    svg.setAttribute('height', String(size || 18));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', strokeColor || 'currentColor');
    svg.setAttribute('stroke-width', String(strokeWidth || 1.8));
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    paths.forEach((d) => {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    });
    return svg;
  }

  function float32ToInt16Base64(float32) {
    const int16 = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
      const s = Math.max(-1, Math.min(1, float32[i]));
      int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    const bytes = new Uint8Array(int16.buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64PcmToFloat32(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const int16 = new Int16Array(bytes.buffer);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 32768;
    }
    return float32;
  }

  function isElementVisible(el) {
    if (!el || el.closest('#bouni-embed-root')) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  function getFieldLabel(el) {
    if (!el) return '';
    if (el.id) {
      const lbl = document.querySelector(`label[for="${CSS.escape ? CSS.escape(el.id) : el.id}"]`);
      if (lbl && lbl.textContent) return lbl.textContent.replace(/\s+/g, ' ').trim();
    }
    const parentLabel = el.closest('label');
    if (parentLabel && parentLabel.textContent) {
      return parentLabel.textContent.replace(/\s+/g, ' ').trim();
    }
    return (
      el.getAttribute('aria-label') ||
      el.getAttribute('placeholder') ||
      el.getAttribute('name') ||
      ''
    ).trim();
  }

  const state = {
    apiKey: '',
    apiBaseUrl: '',
    hostContext: {},
    readPageData: true,
    history: [],
    pendingAttachment: null,
    config: {
      name: 'Bouni AI',
      accentColor: '#2563EB',
      orbStyle: 'neural',
      permittedTools: [],
    },
    isOpen: false,
    isExpanded: false,
    inChatView: false,
    isSending: false,
    // Live Call Agent state
    callActive: false,
    callConnecting: false,
    isMuted: false,
    screenLive: false,
    callStatus: 'Ready',
    ws: null,
    inputCtx: null,
    outputCtx: null,
    micStream: null,
    screenStream: null,
    screenInterval: null,
    processor: null,
    nextStartTime: 0,
    activeSources: new Set(),
    userBuf: '',
    assistantBuf: '',
    liveUserBubble: null,
    liveAssistantBubble: null,
  };

  function resolveBaseUrl(customBase) {
    if (customBase) return String(customBase).replace(/\/$/, '');
    const scriptEl = INITIAL_SCRIPT || document.querySelector('script[data-bouni-key]');
    if (scriptEl && scriptEl.src) {
      try {
        return new URL(scriptEl.src).origin;
      } catch {}
    }
    return window.location.origin;
  }

  function extractLivePageData() {
    if (!state.readPageData) return undefined;
    try {
      const metaDescEl =
        document.querySelector('meta[name="description"]') ||
        document.querySelector('meta[property="og:description"]') ||
        document.querySelector('meta[name="twitter:description"]');
      const metaDescription = metaDescEl ? (metaDescEl.getAttribute('content') || '').trim() : '';

      const siteNameEl = document.querySelector('meta[property="og:site_name"]');
      const siteName = siteNameEl ? (siteNameEl.getAttribute('content') || '').trim().slice(0, 120) : '';

      let selectedText = '';
      try {
        const sel = window.getSelection ? window.getSelection() : null;
        if (sel && sel.toString) {
          const rawSel = sel.toString().replace(/\s+/g, ' ').trim();
          const anchorEl = sel.anchorNode && sel.anchorNode.parentElement;
          if (rawSel && (!anchorEl || !anchorEl.closest('#bouni-embed-root'))) {
            selectedText = rawSel.slice(0, 1500);
          }
        }
      } catch {}

      const headings = [];
      document.querySelectorAll('h1, h2, h3').forEach((el) => {
        if (el.closest('#bouni-embed-root')) return;
        const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt && headings.length < 25) headings.push(txt.slice(0, 180));
      });

      const linksSummary = [];
      const seenLinks = new Set();
      document.querySelectorAll('a[href]').forEach((a) => {
        if (a.closest('#bouni-embed-root')) return;
        const href = a.href;
        const text = (a.textContent || '').replace(/\s+/g, ' ').trim();
        if (!text || !isSafeHttpUrl(href) || seenLinks.has(href)) return;
        seenLinks.add(href);
        if (linksSummary.length < 25) {
          linksSummary.push({ text: text.slice(0, 90), href: href.slice(0, 280) });
        }
      });

      const buttons = [];
      const seenBtn = new Set();
      document
        .querySelectorAll('button, [role="button"], input[type="submit"], a[role="button"]')
        .forEach((btn) => {
          if (buttons.length >= 20 || !isElementVisible(btn)) return;
          const label = (
            btn.getAttribute('aria-label') ||
            btn.value ||
            btn.textContent ||
            ''
          )
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 60);
          if (!label || seenBtn.has(label.toLowerCase())) return;
          seenBtn.add(label.toLowerCase());
          buttons.push({ label, type: btn.tagName.toLowerCase() });
        });

      const inputs = [];
      document.querySelectorAll('input, textarea, select').forEach((inp) => {
        if (inputs.length >= 15 || !isElementVisible(inp)) return;
        const type = (inp.getAttribute('type') || inp.tagName).toLowerCase();
        if (type === 'password' || type === 'hidden' || type === 'file' || type === 'submit') {
          return;
        }
        inputs.push({
          label: getFieldLabel(inp).slice(0, 60),
          name: (inp.getAttribute('name') || '').slice(0, 50),
          type: type.slice(0, 20),
          placeholder: (inp.getAttribute('placeholder') || '').slice(0, 60),
        });
      });

      const tables = [];
      document.querySelectorAll('table').forEach((tbl) => {
        if (tables.length >= 6 || tbl.closest('#bouni-embed-root')) return;
        const rows = [];
        tbl.querySelectorAll('tr').forEach((tr) => {
          if (rows.length >= 25) return;
          const cells = [];
          tr.querySelectorAll('th, td').forEach((cell) => {
            const c = (cell.textContent || '').replace(/\s+/g, ' ').trim();
            if (c) cells.push(c.slice(0, 100));
          });
          if (cells.length > 0) rows.push(cells.join(' | '));
        });
        if (rows.length > 0) tables.push(rows.join('\n').slice(0, 1500));
      });

      const structuredParts = [];
      let structuredLen = 0;
      document.querySelectorAll('script[type="application/ld+json"]').forEach((sc) => {
        if (structuredLen >= 4000) return;
        const raw = (sc.textContent || '').replace(/\s+/g, ' ').trim();
        if (!raw) return;
        const slice = raw.slice(0, Math.min(2000, 4000 - structuredLen));
        structuredParts.push(slice);
        structuredLen += slice.length;
      });
      const structuredData = structuredParts.join('\n');

      const imageAlts = [];
      const seenAlt = new Set();
      document.querySelectorAll('img[alt]').forEach((img) => {
        if (imageAlts.length >= 15 || img.closest('#bouni-embed-root')) return;
        const alt = (img.getAttribute('alt') || '').replace(/\s+/g, ' ').trim();
        if (alt.length < 3 || seenAlt.has(alt.toLowerCase())) return;
        seenAlt.add(alt.toLowerCase());
        imageAlts.push(alt.slice(0, 100));
      });

      // Capture header/nav/footer details (contact emails, phone numbers, addresses, menu labels)
      const hfChunks = [];
      document.querySelectorAll('header, footer').forEach((el) => {
        if (el.closest('#bouni-embed-root')) return;
        const clone = el.cloneNode(true);
        if (clone && clone.querySelectorAll) {
          clone
            .querySelectorAll('#bouni-embed-root, script, style, noscript, svg, template')
            .forEach((n) => n.remove());
        }
        const txt = ((clone && clone.textContent) || '').replace(/\s+/g, ' ').trim();
        if (txt) hfChunks.push(txt.slice(0, 1200));
      });
      const headerFooterText = hfChunks.join(' | ').slice(0, 2400);

      const primaryContainer =
        document.querySelector('main') ||
        document.querySelector('article') ||
        document.querySelector('[role="main"]') ||
        document.body;

      let visibleText = '';
      if (primaryContainer) {
        const clone = primaryContainer.cloneNode(true);
        if (clone && clone.querySelectorAll) {
          clone
            .querySelectorAll('#bouni-embed-root, script, style, noscript, svg, template')
            .forEach((n) => n.remove());
        }
        visibleText = ((clone && clone.textContent) || '').replace(/\s+/g, ' ').trim();
        if (visibleText.length < 180 && primaryContainer !== document.body && document.body) {
          const bodyClone = document.body.cloneNode(true);
          if (bodyClone && bodyClone.querySelectorAll) {
            bodyClone
              .querySelectorAll('#bouni-embed-root, script, style, noscript, svg, template')
              .forEach((n) => n.remove());
          }
          visibleText = ((bodyClone && bodyClone.textContent) || '').replace(/\s+/g, ' ').trim();
        }
      }

      return {
        pageUrl: window.location.href,
        pageTitle: document.title || '',
        siteName,
        metaDescription,
        selectedText,
        headings,
        linksSummary,
        interactiveElements: { buttons, inputs },
        tables,
        structuredData,
        imageAlts,
        headerFooterText,
        visibleText: visibleText.slice(0, 16000),
      };
    } catch {
      return undefined;
    }
  }

  function injectPulseKeyframes() {
    if (document.getElementById('bouni-embed-styles')) return;
    const style = document.createElement('style');
    style.id = 'bouni-embed-styles';
    style.textContent = `
      @keyframes bouniHaloBreath {
        0%, 100% { transform: scale(1); opacity: 0.85; }
        50% { transform: scale(1.07); opacity: 1; }
      }
      @keyframes bouniCursorBlink {
        0%, 49% { opacity: 1; }
        50%, 100% { opacity: 0; }
      }
      .bouni-halo-live {
        animation: bouniHaloBreath 1.8s ease-in-out infinite;
      }
      .bouni-typing-cursor {
        display: inline-block;
        width: 6px;
        height: 13px;
        margin-left: 2px;
        vertical-align: -2px;
        border-radius: 2px;
        background: #2563eb;
        animation: bouniCursorBlink 0.9s steps(1) infinite;
      }
      .bouni-highlight {
        background: #fef08a;
        color: #111827;
        border-radius: 3px;
        padding: 0 2px;
        box-shadow: 0 0 0 2px rgba(250, 204, 21, 0.35);
      }
      #bouni-input::placeholder {
        color: #6b7280;
      }
      .bouni-quick-btn:hover {
        background: #f9fafb !important;
        border-color: #9ca3af !important;
      }
      #bouni-call-btn:hover {
        background: #f0fdf4 !important;
      }
      #bouni-messages::-webkit-scrollbar {
        width: 5px;
      }
      #bouni-messages::-webkit-scrollbar-thumb {
        background: #d1d5db;
        border-radius: 9999px;
      }
    `;
    document.head.appendChild(style);
  }

  // Pure Safe DOM Markdown Renderer (ChatGPT-style formatting, zero innerHTML)
  function appendInlineMarkdown(targetEl, rawLine) {
    const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
    let lastIndex = 0;
    let match;
    while ((match = tokenRegex.exec(rawLine)) !== null) {
      if (match.index > lastIndex) {
        targetEl.appendChild(document.createTextNode(rawLine.slice(lastIndex, match.index)));
      }
      const token = match[0];
      if (token.startsWith('**') && token.endsWith('**')) {
        const strong = document.createElement('strong');
        strong.style.fontWeight = '600';
        strong.textContent = token.slice(2, -2);
        targetEl.appendChild(strong);
      } else if (token.startsWith('`') && token.endsWith('`')) {
        const code = document.createElement('code');
        code.style.cssText =
          'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;background:rgba(15,23,42,0.08);padding:1px 4px;border-radius:4px;';
        code.textContent = token.slice(1, -1);
        targetEl.appendChild(code);
      } else if (token.startsWith('[')) {
        const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
        if (linkMatch && isSafeHttpUrl(linkMatch[2])) {
          const a = document.createElement('a');
          a.href = linkMatch[2];
          a.target = '_blank';
          a.rel = 'noreferrer noopener';
          a.style.cssText = 'color:#2563eb;text-decoration:underline;';
          a.textContent = linkMatch[1];
          targetEl.appendChild(a);
        } else {
          targetEl.appendChild(document.createTextNode(token));
        }
      }
      lastIndex = tokenRegex.lastIndex;
    }
    if (lastIndex < rawLine.length) {
      targetEl.appendChild(document.createTextNode(rawLine.slice(lastIndex)));
    }
  }

  function renderSafeMarkdown(container, text, isStreaming) {
    while (container.firstChild) container.removeChild(container.firstChild);
    const source = String(text || '');
    const fenceRegex = /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g;
    let lastPos = 0;
    let fenceMatch;
    let hasContent = false;

    const renderTextBlock = (blockText) => {
      const lines = blockText.split('\n');
      let listEl = null;
      let listTag = '';

      const flushList = () => {
        if (listEl) {
          container.appendChild(listEl);
          listEl = null;
          listTag = '';
        }
      };

      lines.forEach((rawLine) => {
        const line = rawLine.trimEnd();
        const trimmed = line.trim();
        if (!trimmed) {
          flushList();
          return;
        }

        const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
        if (headingMatch) {
          flushList();
          const h = document.createElement('div');
          const level = headingMatch[1].length;
          h.style.cssText =
            level === 1
              ? 'font-size:13.5px;font-weight:700;margin:6px 0 3px 0;color:#0f172a;'
              : 'font-size:12.5px;font-weight:600;margin:5px 0 2px 0;color:#0f172a;';
          appendInlineMarkdown(h, headingMatch[2]);
          container.appendChild(h);
          hasContent = true;
          return;
        }

        const ulMatch = /^[-*]\s+(.+)$/.exec(trimmed);
        if (ulMatch) {
          if (listTag !== 'ul') {
            flushList();
            listEl = document.createElement('ul');
            listEl.style.cssText = 'margin:3px 0;padding-left:16px;display:flex;flex-direction:column;gap:2px;';
            listTag = 'ul';
          }
          const li = document.createElement('li');
          li.style.cssText = 'list-style-type:disc;';
          appendInlineMarkdown(li, ulMatch[1]);
          listEl.appendChild(li);
          hasContent = true;
          return;
        }

        const olMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
        if (olMatch) {
          if (listTag !== 'ol') {
            flushList();
            listEl = document.createElement('ol');
            listEl.style.cssText = 'margin:3px 0;padding-left:18px;display:flex;flex-direction:column;gap:2px;';
            listTag = 'ol';
          }
          const li = document.createElement('li');
          li.style.cssText = 'list-style-type:decimal;';
          appendInlineMarkdown(li, olMatch[1]);
          listEl.appendChild(li);
          hasContent = true;
          return;
        }

        flushList();
        const p = document.createElement('div');
        p.style.cssText = 'margin:2px 0;line-height:1.48;';
        appendInlineMarkdown(p, line);
        container.appendChild(p);
        hasContent = true;
      });
      flushList();
    };

    while ((fenceMatch = fenceRegex.exec(source)) !== null) {
      if (fenceMatch.index > lastPos) {
        renderTextBlock(source.slice(lastPos, fenceMatch.index));
      }
      const lang = fenceMatch[1] || 'code';
      const codeBody = fenceMatch[2].replace(/\n$/, '');

      const card = document.createElement('div');
      card.style.cssText =
        'margin:6px 0;border-radius:10px;overflow:hidden;background:#0f172a;color:#e2e8f0;font-size:11.5px;';

      const header = document.createElement('div');
      header.style.cssText =
        'display:flex;align-items:center;justify-content:space-between;padding:5px 10px;background:#1e293b;color:#94a3b8;font-size:10.5px;';
      const langSpan = document.createElement('span');
      langSpan.textContent = lang;
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.textContent = 'Copy';
      copyBtn.style.cssText =
        'background:none;border:none;color:#cbd5e1;font-size:10.5px;cursor:pointer;padding:0;';
      copyBtn.addEventListener('click', () => {
        if (navigator.clipboard) {
          navigator.clipboard.writeText(codeBody).then(() => {
            copyBtn.textContent = 'Copied';
            window.setTimeout(() => {
              copyBtn.textContent = 'Copy';
            }, 1400);
          }).catch(() => {});
        }
      });
      header.appendChild(langSpan);
      header.appendChild(copyBtn);

      const pre = document.createElement('pre');
      pre.style.cssText =
        'margin:0;padding:8px 10px;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;line-height:1.42;white-space:pre;';
      const codeEl = document.createElement('code');
      codeEl.textContent = codeBody;
      pre.appendChild(codeEl);

      card.appendChild(header);
      card.appendChild(pre);
      container.appendChild(card);
      hasContent = true;
      lastPos = fenceRegex.lastIndex;
    }

    if (lastPos < source.length) {
      renderTextBlock(source.slice(lastPos));
    }

    if (isStreaming) {
      const cursor = document.createElement('span');
      cursor.className = 'bouni-typing-cursor';
      const lastChild = container.lastChild;
      if (lastChild && lastChild.tagName === 'DIV' && !lastChild.querySelector('pre')) {
        lastChild.appendChild(cursor);
      } else {
        container.appendChild(cursor);
      }
      if (!hasContent) {
        container.setAttribute('aria-busy', 'true');
      }
    } else {
      container.removeAttribute('aria-busy');
    }
  }

  function clearPageHighlights() {
    document.querySelectorAll('mark.bouni-highlight').forEach((mark) => {
      const parent = mark.parentNode;
      if (!parent) return;
      parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
      parent.normalize();
    });
  }

  function appendActionPill(summary, href) {
    const container = document.getElementById('bouni-messages');
    if (!container) return;
    const pill = document.createElement('div');
    pill.style.cssText =
      'align-self:flex-start;display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:9999px;background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;font-size:11px;font-weight:500;max-width:94%;';
    const check = document.createElement('span');
    check.textContent = '✓';
    pill.appendChild(check);
    if (href && isSafeHttpUrl(href)) {
      const link = document.createElement('a');
      link.href = href;
      link.target = '_blank';
      link.rel = 'noreferrer noopener';
      link.textContent = summary;
      link.style.cssText = 'color:#047857;text-decoration:underline;';
      pill.appendChild(link);
    } else {
      const label = document.createElement('span');
      label.textContent = summary;
      pill.appendChild(label);
    }
    container.appendChild(pill);
    container.scrollTop = container.scrollHeight;
  }

  function updateCallCaption(text) {
    const cap = document.getElementById('bouni-call-caption');
    if (!cap) return;
    if (text && text.trim()) {
      cap.textContent = text.trim().slice(-140);
      cap.style.display = 'block';
    } else {
      cap.style.display = 'none';
      cap.textContent = '';
    }
  }

  // Real-time Host Website/Software Action Executor
  function executeHostAction(action) {
    if (!action || !action.actionType) return;
    const type = action.actionType;
    const target = String(action.target || '').trim();
    const value = typeof action.value === 'string' ? action.value : '';
    const summary = String(action.summary || `Executed ${type}`);

    try {
      if (type === 'scroll_to') {
        const lower = target.toLowerCase();
        if (!lower || lower === 'top') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
          appendActionPill(summary);
          return;
        }
        if (lower === 'bottom') {
          window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
          appendActionPill(summary);
          return;
        }
        const candidates = document.querySelectorAll('h1, h2, h3, h4, section, p, div, a, button');
        for (let i = 0; i < candidates.length; i++) {
          const el = candidates[i];
          if (!isElementVisible(el)) continue;
          const txt = (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
          if (txt && txt.includes(lower) && txt.length < 240) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            appendActionPill(summary);
            return;
          }
        }
        appendActionPill(`Could not locate section "${target}"`);
        return;
      }

      if (type === 'highlight_text' && target) {
        clearPageHighlights();
        const lowerTarget = target.toLowerCase();
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
          acceptNode: (node) => {
            const p = node.parentElement;
            if (!p || p.closest('#bouni-embed-root')) return NodeFilter.FILTER_REJECT;
            const tag = p.tagName.toLowerCase();
            if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'textarea') {
              return NodeFilter.FILTER_REJECT;
            }
            return (node.nodeValue || '').toLowerCase().includes(lowerTarget)
              ? NodeFilter.FILTER_ACCEPT
              : NodeFilter.FILTER_SKIP;
          },
        });
        const node = walker.nextNode();
        if (node && node.parentNode) {
          const raw = node.nodeValue || '';
          const idx = raw.toLowerCase().indexOf(lowerTarget);
          if (idx >= 0) {
            const before = document.createTextNode(raw.slice(0, idx));
            const mark = document.createElement('mark');
            mark.className = 'bouni-highlight';
            mark.textContent = raw.slice(idx, idx + target.length);
            const after = document.createTextNode(raw.slice(idx + target.length));
            const parent = node.parentNode;
            parent.insertBefore(before, node);
            parent.insertBefore(mark, node);
            parent.insertBefore(after, node);
            parent.removeChild(node);
            mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
            appendActionPill(summary);
            return;
          }
        }
        appendActionPill(`Text "${target.slice(0, 40)}" not found on page`);
        return;
      }

      if (type === 'click_element' && target) {
        if (BLOCKED_CLICK_WORDS.test(target)) {
          appendActionPill(`Blocked sensitive action "${target}" for safety`);
          return;
        }
        const lower = target.toLowerCase();
        const nodes = document.querySelectorAll('button, a[href], [role="button"], input[type="submit"]');
        for (let i = 0; i < nodes.length; i++) {
          const el = nodes[i];
          if (!isElementVisible(el)) continue;
          const label = (el.getAttribute('aria-label') || el.value || el.textContent || '')
            .replace(/\s+/g, ' ')
            .trim();
          if (label && label.toLowerCase().includes(lower)) {
            if (BLOCKED_CLICK_WORDS.test(label)) {
              appendActionPill(`Blocked sensitive button "${label.slice(0, 40)}"`);
              return;
            }
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.click();
            appendActionPill(summary);
            return;
          }
        }
        appendActionPill(`Button "${target.slice(0, 40)}" not found`);
        return;
      }

      if (type === 'fill_field' && target) {
        const lower = target.toLowerCase();
        const fields = document.querySelectorAll('input, textarea');
        for (let i = 0; i < fields.length; i++) {
          const el = fields[i];
          if (!isElementVisible(el)) continue;
          const fieldType = (el.getAttribute('type') || 'text').toLowerCase();
          if (fieldType === 'password' || fieldType === 'hidden' || fieldType === 'file') {
            continue;
          }
          const lbl = getFieldLabel(el).toLowerCase();
          const ph = (el.getAttribute('placeholder') || '').toLowerCase();
          const nm = (el.getAttribute('name') || '').toLowerCase();
          if (lbl.includes(lower) || ph.includes(lower) || nm.includes(lower)) {
            const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
            if (setter) setter.call(el, value);
            else el.value = value;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.focus();
            appendActionPill(summary);
            return;
          }
        }
        appendActionPill(`Input field "${target.slice(0, 40)}" not found`);
        return;
      }

      if (type === 'navigate_url' && target && isSafeHttpUrl(target)) {
        const parsed = new URL(target, window.location.origin);
        if (parsed.origin === window.location.origin) {
          appendActionPill(summary);
          window.location.assign(parsed.href);
        } else {
          appendActionPill(`Open link: ${summary}`, parsed.href);
        }
        return;
      }

      if (type === 'copy_to_clipboard' && value) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard
            .writeText(value)
            .then(() => appendActionPill(summary))
            .catch(() => appendActionPill('Clipboard permission denied'));
        } else {
          appendActionPill('Clipboard unavailable in this browser');
        }
        return;
      }

      if (type === 'download_file' && value) {
        const safeName = sanitizeFileName(action.fileName);
        const blob = new Blob([value], { type: 'text/plain;charset=utf-8' });
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = safeName;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
        appendActionPill(`Downloaded ${safeName}`);
      }
    } catch {
      appendActionPill(`Action "${type}" could not complete`);
    }
  }

  function setHaloPulse(level) {
    const halo = document.getElementById('bouni-avatar-halo');
    if (!halo) return;
    if (state.callActive || state.callConnecting) {
      halo.classList.add('bouni-halo-live');
      const scale = 1 + Math.min(0.18, level * 0.25);
      halo.style.transform = `scale(${scale.toFixed(3)})`;
    } else {
      halo.classList.remove('bouni-halo-live');
      halo.style.transform = 'scale(1)';
    }
  }

  function updateCallUi() {
    const callBtn = document.getElementById('bouni-call-btn');
    const callControls = document.getElementById('bouni-call-controls');
    const statusText = document.getElementById('bouni-call-status');
    const muteBtn = document.getElementById('bouni-mute-btn');
    const screenBtn = document.getElementById('bouni-screen-btn');
    const miniCallBtn = document.getElementById('bouni-mini-call-btn');

    if (state.callActive || state.callConnecting) {
      if (callBtn) callBtn.style.display = 'none';
      if (callControls) callControls.style.display = 'flex';
      if (statusText) {
        statusText.textContent = state.screenLive
          ? `${state.callStatus} · Screen live`
          : state.callStatus;
      }
      if (muteBtn) {
        muteBtn.textContent = state.isMuted ? 'Unmute' : 'Mute';
        muteBtn.style.color = state.isMuted ? '#dc2626' : '#374151';
        muteBtn.style.borderColor = state.isMuted ? '#fca5a5' : '#d1d5db';
      }
      if (screenBtn) {
        screenBtn.textContent = state.screenLive ? 'Stop Screen' : 'Share Screen';
        screenBtn.style.color = state.screenLive ? '#2563eb' : '#374151';
        screenBtn.style.borderColor = state.screenLive ? '#93c5fd' : '#d1d5db';
      }
      if (miniCallBtn) {
        miniCallBtn.textContent = 'End Call';
        miniCallBtn.style.color = '#dc2626';
        miniCallBtn.style.borderColor = '#dc2626';
      }
    } else {
      if (callBtn) callBtn.style.display = 'inline-flex';
      if (callControls) callControls.style.display = 'none';
      updateCallCaption('');
      if (miniCallBtn) {
        miniCallBtn.textContent = 'Call';
        miniCallBtn.style.color = '#15803d';
        miniCallBtn.style.borderColor = '#16a34a';
      }
    }
    setHaloPulse(0);
  }

  function showChatView(active) {
    state.inChatView = active;
    const homeView = document.getElementById('bouni-home-view');
    const chatView = document.getElementById('bouni-chat-view');
    const backBtn = document.getElementById('bouni-back-btn');
    const miniCallBtn = document.getElementById('bouni-mini-call-btn');

    if (homeView) homeView.style.display = active ? 'none' : 'flex';
    if (chatView) chatView.style.display = active ? 'flex' : 'none';
    if (backBtn) backBtn.style.display = active ? 'inline-flex' : 'none';
    if (miniCallBtn) miniCallBtn.style.display = active ? 'inline-flex' : 'none';
  }

  function clearPlaybackQueue() {
    state.activeSources.forEach((src) => {
      try {
        src.stop();
      } catch {}
    });
    state.activeSources.clear();
    if (state.outputCtx) {
      state.nextStartTime = state.outputCtx.currentTime;
    } else {
      state.nextStartTime = 0;
    }
  }

  function stopScreenShare() {
    if (state.screenInterval) {
      window.clearInterval(state.screenInterval);
      state.screenInterval = null;
    }
    if (state.screenStream) {
      state.screenStream.getTracks().forEach((t) => t.stop());
      state.screenStream = null;
    }
    state.screenLive = false;
    updateCallUi();
  }

  async function startScreenShare() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) return;
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 2 },
        audio: false,
      });
      state.screenStream = displayStream;
      state.screenLive = true;
      updateCallUi();

      const video = document.createElement('video');
      video.srcObject = displayStream;
      video.muted = true;
      await video.play();

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');

      const track = displayStream.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          stopScreenShare();
        };
      }

      const sendFrame = () => {
        if (!state.ws || state.ws.readyState !== WebSocket.OPEN || !ctx) return;
        const maxW = 960;
        const scale = Math.min(1, maxW / (video.videoWidth || maxW));
        canvas.width = Math.round((video.videoWidth || 960) * scale);
        canvas.height = Math.round((video.videoHeight || 540) * scale);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
        const base64 = dataUrl.split(',')[1];
        if (base64) {
          state.ws.send(JSON.stringify({ type: 'video', data: base64 }));
        }
      };

      window.setTimeout(sendFrame, 300);
      state.screenInterval = window.setInterval(sendFrame, 1250);
    } catch {
      state.screenLive = false;
      updateCallUi();
    }
  }

  function play24kHzChunk(base64Audio) {
    const outCtx = state.outputCtx;
    if (!outCtx) return;
    const float32 = base64PcmToFloat32(base64Audio);
    if (!float32.length) return;

    let sumSq = 0;
    for (let i = 0; i < float32.length; i++) sumSq += float32[i] * float32[i];
    const rms = Math.min(1, Math.sqrt(sumSq / float32.length) * 3.5);
    state.callStatus = 'Bouni AI is speaking';
    updateCallUi();
    setHaloPulse(rms);

    const buffer = outCtx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(float32, 0);
    const source = outCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(outCtx.destination);
    const startAt = Math.max(outCtx.currentTime, state.nextStartTime);
    source.start(startAt);
    state.nextStartTime = startAt + buffer.duration;
    state.activeSources.add(source);
    source.onended = () => {
      state.activeSources.delete(source);
      if (state.activeSources.size === 0 && state.callActive) {
        state.callStatus = state.isMuted ? 'Muted' : 'Listening live';
        updateCallUi();
      }
    };
  }

  function createStreamingBubble(role) {
    const container = document.getElementById('bouni-messages');
    if (!container) return null;

    const wrapper = document.createElement('div');
    wrapper.style.cssText =
      role === 'user'
        ? 'align-self:flex-end;max-width:86%;display:flex;flex-direction:column;align-items:flex-end;gap:4px;'
        : 'align-self:flex-start;max-width:94%;display:flex;flex-direction:column;align-items:flex-start;gap:4px;';

    const statusLine = document.createElement('div');
    statusLine.style.cssText =
      'display:none;font-size:10.5px;color:#2563eb;font-weight:500;padding:0 2px;';
    wrapper.appendChild(statusLine);

    const bubble = document.createElement('div');
    bubble.style.cssText =
      role === 'user'
        ? 'background:#111827;color:#ffffff;padding:8px 11px;border-radius:13px;white-space:pre-wrap;word-break:break-word;font-size:12.5px;line-height:1.45;'
        : 'background:#f3f4f6;color:#111827;padding:8px 11px;border-radius:13px;word-break:break-word;font-size:12.5px;line-height:1.45;';
    wrapper.appendChild(bubble);

    container.appendChild(wrapper);
    container.scrollTop = container.scrollHeight;
    return { wrapper, bubble, statusLine, container };
  }

  function attachAssistantFooter(wrapper, text, citations) {
    const actionsRow = document.createElement('div');
    actionsRow.style.cssText =
      'display:flex;flex-wrap:wrap;align-items:center;gap:7px;font-size:10.5px;color:#6b7280;padding:0 2px;';

    const listenBtn = document.createElement('button');
    listenBtn.type = 'button';
    listenBtn.textContent = 'Listen';
    listenBtn.style.cssText =
      'background:none;border:none;color:#6b7280;cursor:pointer;font-size:10.5px;padding:0;text-decoration:underline;';
    listenBtn.addEventListener('click', () => {
      void speakText(text, listenBtn);
    });
    actionsRow.appendChild(listenBtn);

    if (Array.isArray(citations) && citations.length > 0) {
      const sep = document.createElement('span');
      sep.textContent = '·';
      actionsRow.appendChild(sep);

      const label = document.createElement('span');
      label.textContent = 'Sources:';
      actionsRow.appendChild(label);

      citations.slice(0, 4).forEach((cit, idx) => {
        if (idx > 0) {
          const dot = document.createElement('span');
          dot.textContent = '·';
          actionsRow.appendChild(dot);
        }
        if (cit && cit.uri && isSafeHttpUrl(cit.uri)) {
          const link = document.createElement('a');
          link.href = cit.uri;
          link.target = '_blank';
          link.rel = 'noreferrer noopener';
          link.textContent = String(cit.title || cit.uri).slice(0, 36);
          link.style.cssText = 'color:#2563eb;text-decoration:underline;';
          actionsRow.appendChild(link);
        } else if (cit && cit.title) {
          const span = document.createElement('span');
          span.textContent = String(cit.title).slice(0, 36);
          actionsRow.appendChild(span);
        }
      });
    }

    wrapper.appendChild(actionsRow);
  }

  function finalizeLiveUserBubble() {
    if (state.userBuf.trim()) {
      const txt = state.userBuf.trim();
      if (state.liveUserBubble) {
        state.liveUserBubble.bubble.textContent = txt;
      } else {
        appendMessage('user', txt);
      }
      state.history.push({ role: 'user', content: txt });
      state.userBuf = '';
    }
    state.liveUserBubble = null;
  }

  function finalizeLiveAssistantBubble() {
    if (state.assistantBuf.trim()) {
      const txt = state.assistantBuf.trim();
      if (state.liveAssistantBubble) {
        renderSafeMarkdown(state.liveAssistantBubble.bubble, txt, false);
        attachAssistantFooter(state.liveAssistantBubble.wrapper, txt, []);
      } else {
        appendMessage('assistant', txt);
      }
      state.history.push({ role: 'assistant', content: txt });
      state.assistantBuf = '';
    }
    state.liveAssistantBubble = null;
  }

  function flushCallTranscripts() {
    finalizeLiveUserBubble();
    finalizeLiveAssistantBubble();
  }

  function endLiveCall() {
    if (state.heartbeatTimer) {
      window.clearInterval(state.heartbeatTimer);
      state.heartbeatTimer = null;
    }
    flushCallTranscripts();
    stopScreenShare();
    clearPlaybackQueue();

    if (state.processor) {
      try {
        state.processor.disconnect();
      } catch {}
      state.processor = null;
    }
    if (state.micStream) {
      state.micStream.getTracks().forEach((t) => t.stop());
      state.micStream = null;
    }
    if (state.inputCtx) {
      state.inputCtx.close().catch(() => {});
      state.inputCtx = null;
    }
    if (state.outputCtx) {
      state.outputCtx.close().catch(() => {});
      state.outputCtx = null;
    }
    if (state.ws) {
      const activeWs = state.ws;
      state.ws = null;
      try {
        activeWs.close(1000, 'Embed call ended');
      } catch {}
    }
    state.callActive = false;
    state.callConnecting = false;
    state.isMuted = false;
    state.callStatus = 'Ready';
    updateCallUi();
  }

  async function startLiveCall() {
    if (state.callActive || state.callConnecting) {
      endLiveCall();
      return;
    }
    if (!state.apiKey) {
      showChatView(true);
      appendMessage('assistant', 'Embed API key is missing.');
      return;
    }

    state.callConnecting = true;
    state.callStatus = 'Connecting Call Agent...';
    updateCallUi();

    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      state.micStream = micStream;

      const Ctx = window.AudioContext || window.webkitAudioContext;
      let inputCtx;
      let outputCtx;
      try {
        inputCtx = new Ctx({ sampleRate: 16000 });
      } catch {
        inputCtx = new Ctx();
      }
      try {
        outputCtx = new Ctx({ sampleRate: 24000 });
      } catch {
        outputCtx = new Ctx();
      }
      state.inputCtx = inputCtx;
      state.outputCtx = outputCtx;
      await inputCtx.resume().catch(() => {});
      await outputCtx.resume().catch(() => {});
      state.nextStartTime = outputCtx.currentTime;

      const baseUrlObj = new URL(state.apiBaseUrl);
      const wsProto = baseUrlObj.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${wsProto}//${baseUrlObj.host}/ws/embed-live`);
      state.ws = ws;
      let embedWsOpened = false;
      let embedWsErrored = false;

      ws.onopen = () => {
        embedWsOpened = true;
        state.heartbeatTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(JSON.stringify({ type: 'ping' }));
            } catch {}
          }
        }, 20000);
        ws.send(
          JSON.stringify({
            type: 'init',
            apiKey: state.apiKey,
            pageData: extractLivePageData(),
            hostContext: state.hostContext,
          })
        );
      };

      ws.onmessage = (evt) => {
        let msg;
        try {
          msg = JSON.parse(evt.data);
        } catch {
          return;
        }
        if (msg.type === 'pong') return;
        if (msg.type === 'ready') {
          state.callConnecting = false;
          state.callActive = true;
          state.callStatus = 'Listening live';
          updateCallUi();

          const source = inputCtx.createMediaStreamSource(micStream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          state.processor = processor;
          processor.onaudioprocess = (e) => {
            if (state.isMuted || !state.ws || state.ws.readyState !== WebSocket.OPEN) return;
            const channel = e.inputBuffer.getChannelData(0);
            let sumSq = 0;
            for (let i = 0; i < channel.length; i++) sumSq += channel[i] * channel[i];
            const rms = Math.min(1, Math.sqrt(sumSq / channel.length) * 4.0);
            if (state.activeSources.size === 0) setHaloPulse(rms);
            const b64 = float32ToInt16Base64(channel);
            state.ws.send(JSON.stringify({ type: 'audio', data: b64 }));
          };
          source.connect(processor);
          processor.connect(inputCtx.destination);

          void startScreenShare();
        } else if (msg.type === 'audio' && typeof msg.data === 'string') {
          play24kHzChunk(msg.data);
        } else if (msg.type === 'interrupted') {
          clearPlaybackQueue();
          finalizeLiveAssistantBubble();
          state.callStatus = 'Listening live';
          updateCallUi();
        } else if (msg.type === 'inputTranscript' && typeof msg.text === 'string') {
          finalizeLiveAssistantBubble();
          state.userBuf += msg.text;
          if (!state.liveUserBubble) {
            state.liveUserBubble = createStreamingBubble('user');
          }
          if (state.liveUserBubble) {
            state.liveUserBubble.bubble.textContent = state.userBuf;
            const cursor = document.createElement('span');
            cursor.className = 'bouni-typing-cursor';
            cursor.style.background = '#93c5fd';
            state.liveUserBubble.bubble.appendChild(cursor);
            state.liveUserBubble.container.scrollTop = state.liveUserBubble.container.scrollHeight;
          }
          updateCallCaption(`You: ${state.userBuf}`);
        } else if (msg.type === 'outputTranscript' && typeof msg.text === 'string') {
          finalizeLiveUserBubble();
          state.assistantBuf += msg.text;
          if (!state.liveAssistantBubble) {
            state.liveAssistantBubble = createStreamingBubble('assistant');
          }
          if (state.liveAssistantBubble) {
            renderSafeMarkdown(state.liveAssistantBubble.bubble, state.assistantBuf, true);
            state.liveAssistantBubble.container.scrollTop =
              state.liveAssistantBubble.container.scrollHeight;
          }
          updateCallCaption(`Bouni AI: ${state.assistantBuf}`);
        } else if (msg.type === 'activity' && typeof msg.label === 'string') {
          state.callStatus = msg.label;
          updateCallUi();
        } else if (msg.type === 'action' && msg.action) {
          executeHostAction(msg.action);
          state.callStatus = msg.action.summary || 'Action completed';
          updateCallUi();
          updateCallCaption(`✓ ${msg.action.summary || 'Done'}`);
        } else if (msg.type === 'interactionStatus' && msg.status === 'idle') {
          flushCallTranscripts();
        } else if (msg.type === 'citation' && msg.citation) {
          if (state.inChatView) {
            appendMessage('assistant', `Source: ${msg.citation.title}`, [msg.citation]);
          }
        } else if (msg.type === 'error') {
          showChatView(true);
          appendMessage('assistant', msg.error || 'Call Agent encountered an error.');
          endLiveCall();
        } else if (msg.type === 'closed') {
          endLiveCall();
        }
      };

      ws.onerror = () => {
        // Let onclose report the actual close code when available
      };
      ws.onclose = (evt) => {
        if (state.ws !== ws) return;
        if (!embedWsOpened || (evt.code !== 1000 && evt.code !== 1001)) {
          if (!embedWsErrored) {
            embedWsErrored = true;
            showChatView(true);
            appendMessage(
              'assistant',
              embedWsOpened
                ? `Bouni Call Agent disconnected (code ${evt.code}). Please retry.`
                : `Could not connect to Bouni Call Agent WebSocket (code ${evt.code}).`
            );
          }
        }
        endLiveCall();
      };
    } catch (err) {
      showChatView(true);
      appendMessage(
        'assistant',
        err && err.message ? err.message : 'Microphone permission is needed to start the call.'
      );
      endLiveCall();
    }
  }

  async function speakText(text, btnEl) {
    if (!text) return;
    const prevLabel = btnEl ? btnEl.textContent : '';
    if (btnEl) btnEl.textContent = 'Playing...';
    try {
      const res = await fetch(`${state.apiBaseUrl}/api/v1/embed/tts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-bouni-key': state.apiKey,
        },
        body: JSON.stringify({ text: text.slice(0, 1400) }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.audioBase64) {
          const audio = new Audio(`data:audio/wav;base64,${data.audioBase64}`);
          audio.onended = () => {
            if (btnEl) btnEl.textContent = prevLabel;
          };
          await audio.play();
          return;
        }
      }
    } catch {}
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text.slice(0, 800));
      utter.onend = () => {
        if (btnEl) btnEl.textContent = prevLabel;
      };
      window.speechSynthesis.speak(utter);
    } else if (btnEl) {
      btnEl.textContent = prevLabel;
    }
  }

  function appendMessage(role, text, citations) {
    const ref = createStreamingBubble(role);
    if (!ref) return;
    if (role === 'user') {
      ref.bubble.textContent = text;
    } else {
      renderSafeMarkdown(ref.bubble, text, false);
      attachAssistantFooter(ref.wrapper, text, citations);
    }
    ref.container.scrollTop = ref.container.scrollHeight;
  }

  // Real-time SSE Streaming Chat Agent (ChatGPT-style token typing + live actions)
  async function sendToBouni(message, attachmentOverride) {
    const sendBtn = document.getElementById('bouni-send-btn');
    const attachment = attachmentOverride || state.pendingAttachment;
    state.pendingAttachment = null;
    updateAttachmentBadge();

    showChatView(true);
    state.isSending = true;
    if (sendBtn) sendBtn.disabled = true;

    const assistantRef = createStreamingBubble('assistant');
    if (assistantRef) {
      assistantRef.statusLine.textContent = 'Thinking...';
      assistantRef.statusLine.style.display = 'block';
      renderSafeMarkdown(assistantRef.bubble, '', true);
    }

    let accText = '';
    const collectedCitations = [];
    let gotDone = false;

    try {
      const pageData = extractLivePageData();
      const res = await fetch(`${state.apiBaseUrl}/api/v1/embed/chat/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-bouni-key': state.apiKey,
        },
        body: JSON.stringify({
          message,
          hostContext: state.hostContext,
          pageData,
          history: state.history.slice(-10),
          attachment: attachment || undefined,
        }),
      });

      if (!res.ok || !res.body) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Request failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const chunk of events) {
          const line = chunk
            .split('\n')
            .find((l) => l.startsWith('data:'));
          if (!line) continue;
          let evt;
          try {
            evt = JSON.parse(line.slice(5).trim());
          } catch {
            continue;
          }

          if (evt.type === 'activity' && evt.data && evt.data.label && assistantRef) {
            assistantRef.statusLine.textContent = String(evt.data.label);
            assistantRef.statusLine.style.display = 'block';
          } else if (evt.type === 'token' && evt.data && typeof evt.data.text === 'string') {
            accText += evt.data.text;
            if (assistantRef) {
              assistantRef.statusLine.style.display = 'none';
              renderSafeMarkdown(assistantRef.bubble, accText, true);
              assistantRef.container.scrollTop = assistantRef.container.scrollHeight;
            }
          } else if (evt.type === 'citation' && evt.data) {
            if (!collectedCitations.some((c) => c.sourceId === evt.data.sourceId)) {
              collectedCitations.push(evt.data);
            }
          } else if (evt.type === 'action' && evt.data) {
            executeHostAction(evt.data);
          } else if (evt.type === 'error' && evt.data) {
            throw new Error(evt.data.message || 'Bouni AI encountered an error.');
          } else if (evt.type === 'done' && evt.data) {
            gotDone = true;
            if (!accText && evt.data.reply) {
              accText = String(evt.data.reply);
            }
            const finalCitations =
              Array.isArray(evt.data.citations) && evt.data.citations.length > 0
                ? evt.data.citations
                : collectedCitations;
            if (assistantRef) {
              assistantRef.statusLine.style.display = 'none';
              renderSafeMarkdown(assistantRef.bubble, accText, false);
              attachAssistantFooter(assistantRef.wrapper, accText, finalCitations);
              assistantRef.container.scrollTop = assistantRef.container.scrollHeight;
            }
          }
        }
      }

      if (!gotDone && assistantRef) {
        assistantRef.statusLine.style.display = 'none';
        renderSafeMarkdown(
          assistantRef.bubble,
          accText || 'Unable to complete response.',
          false
        );
        if (accText) {
          attachAssistantFooter(assistantRef.wrapper, accText, collectedCitations);
        }
      }

      if (accText.trim()) {
        state.history.push({ role: 'user', content: message });
        state.history.push({ role: 'assistant', content: accText.trim() });
      }
    } catch (err) {
      const errMsg = err && err.message ? err.message : 'Unable to reach Bouni AI.';
      if (assistantRef) {
        assistantRef.statusLine.style.display = 'none';
        renderSafeMarkdown(assistantRef.bubble, errMsg, false);
        assistantRef.bubble.style.color = '#b91c1c';
      } else {
        appendMessage('assistant', errMsg);
      }
    } finally {
      state.isSending = false;
      if (sendBtn) sendBtn.disabled = false;
    }
  }

  function updateAttachmentBadge() {
    const badge = document.getElementById('bouni-attachment-bar');
    const label = document.getElementById('bouni-attachment-name');
    if (!badge || !label) return;
    if (state.pendingAttachment) {
      label.textContent = state.pendingAttachment.name;
      badge.style.display = 'flex';
    } else {
      badge.style.display = 'none';
    }
  }

  function handleFileSelected(file) {
    if (!file) return;
    const isBinary = file.type.startsWith('image/') || file.type === 'application/pdf';
    if (isBinary) {
      if (file.size > 5 * 1024 * 1024) {
        showChatView(true);
        appendMessage('assistant', 'Please attach an image or PDF smaller than 5 MB.');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        const b64 = res.split(',')[1] || '';
        state.pendingAttachment = {
          name: file.name,
          mimeType: file.type,
          dataBase64: b64,
        };
        updateAttachmentBadge();
      };
      reader.readAsDataURL(file);
    } else {
      if (file.size > 200 * 1024) {
        showChatView(true);
        appendMessage('assistant', 'Please attach a text or code file smaller than 200 KB.');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        state.pendingAttachment = {
          name: file.name,
          mimeType: file.type || 'text/plain',
          textContent: String(reader.result || ''),
        };
        updateAttachmentBadge();
      };
      reader.readAsText(file);
    }
  }

  function createWidgetDom() {
    if (document.getElementById('bouni-embed-root')) return;
    injectPulseKeyframes();

    const accent = sanitizeHexColor(state.config.accentColor);
    const logoSrc = `${state.apiBaseUrl}/bouni-icon.png`;

    const root = document.createElement('div');
    root.id = 'bouni-embed-root';
    root.style.cssText =
      'position:fixed;bottom:20px;right:20px;z-index:2147483000;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Inter,sans-serif;';

    // Slightly smaller, sleek white rounded card panel
    const panel = document.createElement('div');
    panel.id = 'bouni-embed-panel';
    panel.style.cssText =
      'display:none;width:316px;max-width:calc(100vw - 24px);height:536px;max-height:calc(100vh - 96px);background:#ffffff;color:#111827;border-radius:22px;box-shadow:0 22px 54px rgba(15,23,42,0.16),0 1px 3px rgba(15,23,42,0.06);flex-direction:column;overflow:hidden;margin-bottom:12px;padding:15px 17px 15px 17px;box-sizing:border-box;transition:width 0.2s ease,height 0.2s ease;';

    // Top Header Bar (Expand left, Home/Call/Close right — NO "YOUR AI FELLOW")
    const topBar = document.createElement('div');
    topBar.style.cssText =
      'display:flex;align-items:center;justify-content:space-between;min-height:24px;flex-shrink:0;';

    const topLeft = document.createElement('div');
    topLeft.style.cssText = 'display:flex;align-items:center;gap:6px;';

    const expandBtn = document.createElement('button');
    expandBtn.id = 'bouni-expand-btn';
    expandBtn.type = 'button';
    expandBtn.setAttribute('aria-label', 'Expand panel');
    expandBtn.style.cssText =
      'background:none;border:none;color:#6b7280;cursor:pointer;padding:3px;display:inline-flex;align-items:center;justify-content:center;border-radius:6px;';
    expandBtn.appendChild(createSvgIcon(['M4 9V4h5', 'M20 15v5h-5'], 15, '#6b7280', 1.9));
    topLeft.appendChild(expandBtn);

    const backBtn = document.createElement('button');
    backBtn.id = 'bouni-back-btn';
    backBtn.type = 'button';
    backBtn.setAttribute('aria-label', 'Back to Bouni AI home');
    backBtn.style.cssText =
      'display:none;background:none;border:none;color:#6b7280;cursor:pointer;font-size:11.5px;font-weight:500;padding:3px 5px;border-radius:6px;';
    backBtn.textContent = 'Home';
    topLeft.appendChild(backBtn);

    const topRight = document.createElement('div');
    topRight.style.cssText = 'display:flex;align-items:center;gap:6px;';

    const miniCallBtn = document.createElement('button');
    miniCallBtn.id = 'bouni-mini-call-btn';
    miniCallBtn.type = 'button';
    miniCallBtn.style.cssText =
      'display:none;background:#ffffff;border:1.5px solid #16a34a;color:#15803d;border-radius:9999px;padding:3px 10px;font-size:11.5px;font-weight:500;cursor:pointer;';
    miniCallBtn.textContent = 'Call';
    topRight.appendChild(miniCallBtn);

    const closeBtn = document.createElement('button');
    closeBtn.id = 'bouni-close-btn';
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Minimize Bouni AI');
    closeBtn.style.cssText =
      'background:none;border:none;color:#6b7280;cursor:pointer;font-size:19px;line-height:1;padding:1px 4px;';
    closeBtn.textContent = '×';
    topRight.appendChild(closeBtn);

    topBar.appendChild(topLeft);
    topBar.appendChild(topRight);

    // Home View
    const homeView = document.createElement('div');
    homeView.id = 'bouni-home-view';
    homeView.style.cssText =
      'flex:1;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:6px 0 10px 0;min-height:0;';

    const hero = document.createElement('div');
    hero.style.cssText =
      'display:flex;flex-direction:column;align-items:center;justify-content:center;flex:1;width:100%;gap:14px;';

    const titleEl = document.createElement('div');
    titleEl.id = 'bouni-widget-title';
    titleEl.style.cssText =
      'font-size:17px;font-weight:500;color:#111827;letter-spacing:-0.01em;text-align:center;';
    titleEl.textContent = 'Bouni AI';

    const avatarOuter = document.createElement('div');
    avatarOuter.style.cssText =
      'position:relative;width:154px;height:154px;display:flex;align-items:center;justify-content:center;flex-shrink:0;';

    const avatarHalo = document.createElement('div');
    avatarHalo.id = 'bouni-avatar-halo';
    avatarHalo.style.cssText =
      'position:absolute;inset:5px;border-radius:9999px;background:radial-gradient(circle at 28% 24%, rgba(196,181,253,0.45), transparent 55%),radial-gradient(circle at 76% 62%, rgba(125,211,252,0.42), transparent 58%),radial-gradient(circle at 30% 78%, rgba(252,165,165,0.28), transparent 55%);filter:blur(10px);transition:transform 0.16s ease;';
    avatarOuter.appendChild(avatarHalo);

    const avatarCircle = document.createElement('div');
    avatarCircle.style.cssText =
      'position:relative;width:128px;height:128px;border-radius:9999px;background:#ffffff;display:flex;align-items:center;justify-content:center;overflow:hidden;box-shadow:0 5px 22px rgba(15,23,42,0.06);padding:12px;box-sizing:border-box;';

    const avatarImg = document.createElement('img');
    avatarImg.src = logoSrc;
    avatarImg.alt = 'Bouni AI';
    avatarImg.style.cssText = 'width:100%;height:100%;object-fit:contain;';
    avatarCircle.appendChild(avatarImg);
    avatarOuter.appendChild(avatarCircle);

    const callBtn = document.createElement('button');
    callBtn.id = 'bouni-call-btn';
    callBtn.type = 'button';
    callBtn.style.cssText =
      'display:inline-flex;align-items:center;justify-content:center;width:170px;height:38px;border-radius:9999px;border:1.5px solid #16a34a;background:#ffffff;color:#15803d;font-size:14px;font-weight:500;cursor:pointer;transition:background 0.15s ease;';
    callBtn.textContent = 'Call';

    // Active Call Controls + Real-Time Live Caption Strip
    const callControls = document.createElement('div');
    callControls.id = 'bouni-call-controls';
    callControls.style.cssText =
      'display:none;flex-direction:column;align-items:center;gap:6px;width:100%;';

    const callStatus = document.createElement('div');
    callStatus.id = 'bouni-call-status';
    callStatus.style.cssText = 'font-size:11.5px;font-weight:500;color:#15803d;text-align:center;';
    callStatus.textContent = 'Connecting...';
    callControls.appendChild(callStatus);

    const callBtnRow = document.createElement('div');
    callBtnRow.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:5px;flex-wrap:wrap;';

    const muteBtn = document.createElement('button');
    muteBtn.id = 'bouni-mute-btn';
    muteBtn.type = 'button';
    muteBtn.style.cssText =
      'padding:5px 10px;border-radius:9999px;border:1px solid #d1d5db;background:#ffffff;color:#374151;font-size:11.5px;font-weight:500;cursor:pointer;';
    muteBtn.textContent = 'Mute';

    const screenBtn = document.createElement('button');
    screenBtn.id = 'bouni-screen-btn';
    screenBtn.type = 'button';
    screenBtn.style.cssText =
      'padding:5px 10px;border-radius:9999px;border:1px solid #d1d5db;background:#ffffff;color:#374151;font-size:11.5px;font-weight:500;cursor:pointer;';
    screenBtn.textContent = 'Share Screen';

    const endBtn = document.createElement('button');
    endBtn.id = 'bouni-end-btn';
    endBtn.type = 'button';
    endBtn.style.cssText =
      'padding:5px 10px;border-radius:9999px;border:1.5px solid #dc2626;background:#ffffff;color:#dc2626;font-size:11.5px;font-weight:500;cursor:pointer;';
    endBtn.textContent = 'End';

    const callCaption = document.createElement('div');
    callCaption.id = 'bouni-call-caption';
    callCaption.style.cssText =
      'display:none;width:100%;box-sizing:border-box;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:6px 9px;font-size:11px;color:#334155;line-height:1.35;text-align:left;max-height:54px;overflow:hidden;cursor:pointer;';
    callCaption.addEventListener('click', () => showChatView(true));

    callBtnRow.appendChild(muteBtn);
    callBtnRow.appendChild(screenBtn);
    callBtnRow.appendChild(endBtn);
    callControls.appendChild(callBtnRow);
    callControls.appendChild(callCaption);

    hero.appendChild(titleEl);
    hero.appendChild(avatarOuter);
    hero.appendChild(callBtn);
    hero.appendChild(callControls);

    // 3 Stacked Rounded Prompt Buttons
    const quickStack = document.createElement('div');
    quickStack.style.cssText = 'display:flex;flex-direction:column;gap:7px;width:100%;flex-shrink:0;';

    const quickPrompts = [
      'Sum up this page',
      'Give me an example',
      'Quiz me on this page',
    ];
    quickPrompts.forEach((promptText) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bouni-quick-btn';
      btn.style.cssText =
        'width:100%;padding:7px 12px;border-radius:9999px;border:1px solid #d1d5db;background:#ffffff;color:#4b5563;font-size:12.5px;font-weight:400;text-align:center;cursor:pointer;transition:background 0.15s ease,border-color 0.15s ease;';
      btn.textContent = promptText;
      btn.addEventListener('click', () => {
        appendMessage('user', promptText);
        void sendToBouni(promptText);
      });
      quickStack.appendChild(btn);
    });

    homeView.appendChild(hero);
    homeView.appendChild(quickStack);

    // Chat Transcript View
    const chatView = document.createElement('div');
    chatView.id = 'bouni-chat-view';
    chatView.style.cssText =
      'display:none;flex:1;flex-direction:column;min-height:0;padding:6px 0 10px 0;';

    const messagesEl = document.createElement('div');
    messagesEl.id = 'bouni-messages';
    messagesEl.style.cssText =
      'flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:9px;padding:4px 2px;';
    chatView.appendChild(messagesEl);

    // Attachment preview strip
    const attachBar = document.createElement('div');
    attachBar.id = 'bouni-attachment-bar';
    attachBar.style.cssText =
      'display:none;align-items:center;justify-content:space-between;background:#f3f4f6;border-radius:8px;padding:5px 9px;margin-bottom:7px;font-size:11px;color:#374151;flex-shrink:0;';
    const attachName = document.createElement('span');
    attachName.id = 'bouni-attachment-name';
    attachName.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    const attachRemove = document.createElement('button');
    attachRemove.type = 'button';
    attachRemove.textContent = '×';
    attachRemove.style.cssText =
      'background:none;border:none;color:#6b7280;cursor:pointer;font-size:14px;padding:0 2px;';
    attachRemove.addEventListener('click', () => {
      state.pendingAttachment = null;
      updateAttachmentBadge();
    });
    attachBar.appendChild(attachName);
    attachBar.appendChild(attachRemove);

    // Bottom Rounded Composer
    const fileInput = document.createElement('input');
    fileInput.id = 'bouni-file-input';
    fileInput.type = 'file';
    fileInput.style.display = 'none';
    fileInput.addEventListener('change', () => {
      const f = fileInput.files && fileInput.files[0];
      if (f) handleFileSelected(f);
      fileInput.value = '';
    });

    const form = document.createElement('form');
    form.id = 'bouni-form';
    form.style.cssText =
      'display:flex;align-items:center;gap:9px;background:#eef2f6;border-radius:13px;padding:9px 12px;flex-shrink:0;';

    const clipBtn = document.createElement('button');
    clipBtn.type = 'button';
    clipBtn.setAttribute('aria-label', 'Attach file');
    clipBtn.style.cssText =
      'background:none;border:none;color:#4b5563;cursor:pointer;padding:0;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;';
    clipBtn.appendChild(
      createSvgIcon(
        ['M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48'],
        16,
        '#4b5563',
        1.8
      )
    );
    clipBtn.addEventListener('click', () => fileInput.click());

    const input = document.createElement('input');
    input.id = 'bouni-input';
    input.type = 'text';
    input.placeholder = 'Ask Bouni AI';
    input.style.cssText =
      'flex:1;min-width:0;border:none;background:transparent;color:#111827;font-size:13px;outline:none;padding:0;';

    const sendBtn = document.createElement('button');
    sendBtn.id = 'bouni-send-btn';
    sendBtn.type = 'submit';
    sendBtn.setAttribute('aria-label', 'Send message');
    sendBtn.style.cssText =
      'background:none;border:none;color:#111827;cursor:pointer;padding:0;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;';
    sendBtn.appendChild(
      createSvgIcon(['M22 2L11 13', 'M22 2l-7 20-4-9-9-4 20-7z'], 16, '#111827', 1.8)
    );

    form.appendChild(clipBtn);
    form.appendChild(input);
    form.appendChild(sendBtn);

    panel.appendChild(topBar);
    panel.appendChild(homeView);
    panel.appendChild(chatView);
    panel.appendChild(attachBar);
    panel.appendChild(fileInput);
    panel.appendChild(form);

    // Floating Circular Bouni Icon Launcher
    const launcher = document.createElement('button');
    launcher.id = 'bouni-launcher';
    launcher.type = 'button';
    launcher.setAttribute('aria-label', 'Open Bouni AI');
    launcher.style.cssText = `width:54px;height:54px;border-radius:9999px;border:2px solid ${accent};background:#ffffff;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 10px 26px rgba(15,23,42,0.18);margin-left:auto;padding:6px;overflow:hidden;transition:transform 0.16s ease;`;

    const launcherImg = document.createElement('img');
    launcherImg.src = logoSrc;
    launcherImg.alt = 'Bouni AI';
    launcherImg.style.cssText = 'width:100%;height:100%;object-fit:contain;border-radius:9999px;';
    launcher.appendChild(launcherImg);

    root.appendChild(panel);
    root.appendChild(launcher);
    document.body.appendChild(root);

    // Events
    launcher.addEventListener('mouseenter', () => {
      launcher.style.transform = 'scale(1.06)';
    });
    launcher.addEventListener('mouseleave', () => {
      launcher.style.transform = 'scale(1)';
    });
    launcher.addEventListener('click', () => {
      state.isOpen = !state.isOpen;
      panel.style.display = state.isOpen ? 'flex' : 'none';
      if (state.isOpen && state.inChatView) input.focus();
    });

    closeBtn.addEventListener('click', () => {
      state.isOpen = false;
      panel.style.display = 'none';
    });

    expandBtn.addEventListener('click', () => {
      state.isExpanded = !state.isExpanded;
      panel.style.width = state.isExpanded ? '490px' : '316px';
      panel.style.height = state.isExpanded ? '640px' : '536px';
    });

    backBtn.addEventListener('click', () => {
      showChatView(false);
    });

    callBtn.addEventListener('click', () => void startLiveCall());
    miniCallBtn.addEventListener('click', () => void startLiveCall());
    endBtn.addEventListener('click', () => endLiveCall());
    muteBtn.addEventListener('click', () => {
      state.isMuted = !state.isMuted;
      state.callStatus = state.isMuted ? 'Muted' : 'Listening live';
      updateCallUi();
    });
    screenBtn.addEventListener('click', () => {
      if (state.screenLive) stopScreenShare();
      else void startScreenShare();
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (state.isSending) return;
      const text = input.value.trim();
      if (!text && !state.pendingAttachment) return;
      input.value = '';
      if (state.callActive && state.ws && state.ws.readyState === WebSocket.OPEN && text) {
        state.ws.send(JSON.stringify({ type: 'text', text }));
        appendMessage('user', text);
        showChatView(true);
        return;
      }
      const displayMsg = text || (state.pendingAttachment ? `Analyze: ${state.pendingAttachment.name}` : '');
      appendMessage('user', displayMsg);
      void sendToBouni(displayMsg);
    });
  }

  async function fetchRemoteConfig() {
    try {
      const res = await fetch(`${state.apiBaseUrl}/api/v1/embed/config`, {
        headers: { 'x-bouni-key': state.apiKey },
      });
      if (!res.ok) return;
      const cfg = await res.json();
      state.config = Object.assign(state.config, cfg);
      const accent = sanitizeHexColor(state.config.accentColor);
      const launcherEl = document.getElementById('bouni-launcher');
      if (launcherEl) launcherEl.style.borderColor = accent;
    } catch {}
  }

  window.BouniCall = {
    __initialized: true,
    init: function (options) {
      const opts = options || {};
      state.apiKey = opts.apiKey || '';
      state.apiBaseUrl = resolveBaseUrl(opts.apiBaseUrl);
      state.hostContext = opts.hostContext || {};
      state.readPageData = opts.readPageData !== false;
      createWidgetDom();
      if (state.apiKey) void fetchRemoteConfig();
    },
    setContext: function (ctx) {
      state.hostContext = Object.assign({}, state.hostContext, ctx || {});
    },
    startCall: function () {
      window.BouniCall.open();
      void startLiveCall();
    },
    endCall: function () {
      endLiveCall();
    },
    open: function () {
      const panel = document.getElementById('bouni-embed-panel');
      if (panel) {
        state.isOpen = true;
        panel.style.display = 'flex';
      }
    },
    close: function () {
      const panel = document.getElementById('bouni-embed-panel');
      if (panel) {
        state.isOpen = false;
        panel.style.display = 'none';
      }
    },
    destroy: function () {
      endLiveCall();
      const existing = document.getElementById('bouni-embed-root');
      if (existing) existing.remove();
      state.isOpen = false;
      state.inChatView = false;
      state.history = [];
    },
  };

  function autoBootFromScriptTag() {
    const autoScript = INITIAL_SCRIPT || document.querySelector('script[data-bouni-key]');
    if (!autoScript) return;
    const key = autoScript.getAttribute('data-bouni-key');
    if (!key) return;
    const readPageAttr = autoScript.getAttribute('data-read-page');
    window.BouniCall.init({
      apiKey: key,
      readPageData: readPageAttr !== 'false',
    });
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', autoBootFromScriptTag);
  } else {
    autoBootFromScriptTag();
  }
})();
