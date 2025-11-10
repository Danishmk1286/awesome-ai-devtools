// AI Color Contrast Assistant - Browser Extension
// Automatically detects and fixes color contrast issues for WCAG compliance

const DEBUG_HOVER = false;
const __colCanvas = document.createElement("canvas");
const __colCtx = __colCanvas.getContext("2d", { willReadFrequently: true });

function parseCSSColorToRGBA(css, fallback = [0, 0, 0, 1]) {
  if (!css || css === "transparent" || css === "rgba(0, 0, 0, 0)") {
    return fallback;
  }

  try {
    __colCtx.fillStyle = "#000";
    __colCtx.fillStyle = css;
    const computed = __colCtx.fillStyle;

    // Handle HEX format (#RRGGBB or #RGB)
    if (computed.startsWith("#")) {
      const hex = computed.substring(1);
      let r, g, b;

      if (hex.length === 3) {
        // #RGB format
        r = parseInt(hex[0] + hex[0], 16);
        g = parseInt(hex[1] + hex[1], 16);
        b = parseInt(hex[2] + hex[2], 16);
      } else if (hex.length === 6) {
        // #RRGGBB format
        r = parseInt(hex.substring(0, 2), 16);
        g = parseInt(hex.substring(2, 4), 16);
        b = parseInt(hex.substring(4, 6), 16);
      } else {
        return fallback;
      }

      return [r, g, b, 1];
    }

    // Handle rgb() or rgba() format
    const m = computed.match(/rgba?\(([^)]+)\)/i);
    if (!m) {
      return fallback;
    }

    const parts = m[1].split(",").map((s) => s.trim());
    const r = Math.min(255, Math.max(0, parseFloat(parts[0])));
    const g = Math.min(255, Math.max(0, parseFloat(parts[1])));
    const b = Math.min(255, Math.max(0, parseFloat(parts[2])));
    const a =
      parts[3] !== undefined
        ? Math.min(1, Math.max(0, parseFloat(parts[3])))
        : 1;

    return [r, g, b, a];
  } catch (e) {
    console.warn(`🎨 Error parsing color "${css}":`, e);
    return fallback;
  }
}

function toLinear(c) {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function relLuminance([r, g, b]) {
  const R = toLinear(r);
  const G = toLinear(g);
  const B = toLinear(b);
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

function wcagContrast(fgRGB, bgRGB) {
  const L1 = relLuminance(fgRGB);
  const L2 = relLuminance(bgRGB);
  const lighter = Math.max(L1, L2);
  const darker = Math.min(L1, L2);
  return (lighter + 0.05) / (darker + 0.05);
}

// HSL conversion helpers for brand-preserving hover colors
function rgbToHsl([r, g, b]) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h,
    s,
    l = (max + min) / 2;

  if (max === min) {
    h = s = 0; // achromatic
  } else {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
        break;
      case g:
        h = ((b - r) / d + 2) / 6;
        break;
      case b:
        h = ((r - g) / d + 4) / 6;
        break;
    }
  }
  return [h * 360, s * 100, l * 100];
}

function hslToRgb([h, s, l]) {
  h /= 360;
  s /= 100;
  l /= 100;
  let r, g, b;

  if (s === 0) {
    r = g = b = l; // achromatic
  } else {
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

// Utility: Convert RGB array to RGB string
// Handles arrays of any length, taking only the first 3 elements (r, g, b)
function rgbToStr(rgb) {
  const [r = 0, g = 0, b = 0] = Array.isArray(rgb) ? rgb : [0, 0, 0];
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}

// Alpha blend: place src over dst
function blendRGBA(src, dst) {
  const [sr, sg, sb, sa] = src;
  const [dr, dg, db, da] = dst;
  const outA = sa + da * (1 - sa);
  if (outA === 0) return [0, 0, 0, 0];
  const outR = (sr * sa + dr * da * (1 - sa)) / outA;
  const outG = (sg * sa + dg * da * (1 - sa)) / outA;
  const outB = (sb * sa + db * da * (1 - sa)) / outA;
  return [outR, outG, outB, outA];
}

// Standard alpha compositing: blendColors(fgRGBA, bgRGBA)
// Uses the formula: blendedRGB = fg.r * fg.a + bg.r * (1 - fg.a)
function blendColors(fgRGBA, bgRGBA) {
  const [fr, fg, fb, fa] = fgRGBA;
  const [br, bg, bb, ba] = bgRGBA;

  // Standard alpha compositing formula
  const blendedR = fr * fa + br * (1 - fa);
  const blendedG = fg * fa + bg * (1 - fa);
  const blendedB = fb * fa + bb * (1 - fa);

  // Result alpha is the combination (for further blending)
  const blendedA = fa + ba * (1 - fa);

  return [blendedR, blendedG, blendedB, blendedA];
}

// Effective background calculation

function getEffectiveBackgroundRGBA(el) {
  const defaultBg = [255, 255, 255, 1];
  let acc = defaultBg;
  const chain = [];
  let node = el;
  let hasTransparencyChain = false;
  let hasImageBackground = false;

  // Walk up the DOM tree
  while (node && node !== document.body.parentElement) {
    chain.push(node);
    node = node.parentElement;
    // Stop if we hit a shadow root
    if (!node && el.getRootNode) {
      const root = el.getRootNode();
      if (root !== document) {
        node = root.host;
      }
    }
  }

  chain.reverse();

  // [DEBUG BLEND] - Track blending layers
  const blendLayers = [];

  for (const n of chain) {
    try {
      const cs = getComputedStyle(n);

      // Check for gradient background
      if (hasBackgroundGradient(n)) {
        const gradientColor = getGradientAverageColor(cs.backgroundImage);
        if (gradientColor && gradientColor[3] > 0) {
          const beforeAcc = [...acc];
          acc = blendRGBA(gradientColor, acc);

          // [DEBUG BLEND] - Log gradient layer
          if (n === el || DEBUG_HOVER) {
            blendLayers.push({
              element: n === el ? "target" : n.tagName,
              type: "gradient",
              color: `rgba(${Math.round(gradientColor[0])},${Math.round(
                gradientColor[1]
              )},${Math.round(gradientColor[2])},${gradientColor[3].toFixed(
                2
              )})`,
              alpha: gradientColor[3],
              blended: `rgba(${Math.round(acc[0])},${Math.round(
                acc[1]
              )},${Math.round(acc[2])},${acc[3].toFixed(2)})`,
            });
          }

          if (n === el) {
            console.log(
              `🎨 Element has gradient background, using darkest color: rgb(${Math.round(
                gradientColor[0]
              )},${Math.round(gradientColor[1])},${Math.round(
                gradientColor[2]
              )})`
            );
          }

          // Check for transparency in gradient
          if (gradientColor[3] < 1) {
            hasTransparencyChain = true;
          }

          continue;
        }
      }

      // Check for background image (exclude gradients - they're handled separately above)
      // Mark if ANY element in the chain has a background image
      // Visibility will be determined later based on background color opacity
      const bgImage = cs.backgroundImage;
      if (bgImage && bgImage !== "none" && !bgImage.includes("gradient")) {
        hasImageBackground = true;
        if (!n.getAttribute("data-has-bg-image")) {
          n.setAttribute("data-has-bg-image", "true");
          if (n === el || DEBUG_HOVER) {
            console.log(`🖼️ ${n === el ? 'Element' : n.tagName} has background image`);
          }
        }
      }

      // Parse background color and check for transparency
      const bg = parseCSSColorToRGBA(cs.backgroundColor, [0, 0, 0, 0]);

      // Detect transparency: if alpha < 1, we have a transparency chain
      if (bg[3] > 0 && bg[3] < 1) {
        hasTransparencyChain = true;
      }

      // Stop at first opaque background (alpha >= 1) unless we're at the target element
      // Continue blending if we haven't reached an opaque background yet
      if (bg[3] > 0) {
        const beforeAcc = [...acc];
        acc = blendRGBA(bg, acc);

        // [DEBUG BLEND] - Log background color layer
        if (n === el || (DEBUG_HOVER && bg[3] < 1)) {
          blendLayers.push({
            element: n === el ? "target" : n.tagName,
            type: "background-color",
            color: `rgba(${Math.round(bg[0])},${Math.round(bg[1])},${Math.round(
              bg[2]
            )},${bg[3].toFixed(2)})`,
            alpha: bg[3],
            blended: `rgba(${Math.round(acc[0])},${Math.round(
              acc[1]
            )},${Math.round(acc[2])},${acc[3].toFixed(2)})`,
          });
        }

        // If we hit an opaque background (alpha >= 1) and we're not at the target element,
        // we can stop here (but continue to check for images/gradients on target)
        if (bg[3] >= 1 && n !== el) {
          // Still continue to check target element for images/gradients
        }
      }
    } catch (e) {
      // Skip if getComputedStyle fails
    }
  }

  // [DEBUG BLEND] - Log all layers if debugging
  if (DEBUG_HOVER && blendLayers.length > 0) {
    console.log(`   [DEBUG BLEND] Background composition for ${el.tagName}:`);
    blendLayers.forEach((layer, idx) => {
      console.log(
        `   [DEBUG BLEND]   Layer ${idx + 1} (${layer.element}): ${
          layer.type
        } ${layer.color} → blended: ${layer.blended}`
      );
    });
    console.log(
      `   [DEBUG BLEND]   Final blended background: rgba(${Math.round(
        acc[0]
      )},${Math.round(acc[1])},${Math.round(acc[2])},${acc[3].toFixed(2)})`
    );
    console.log(
      `   [DEBUG BLEND]   Has transparency chain: ${hasTransparencyChain}, Has image background: ${hasImageBackground}`
    );
  }

  // Store transparency and image flags on the target element for overlay logic
  // CRITICAL: Always store on the target element (el), not just when it's the last in chain
  // This ensures child elements (h2, p) inside sections with background images get the flag
  el._aiHasTransparencyChain = hasTransparencyChain;
  el._aiHasImageBackground = hasImageBackground;

  // Return full RGBA including alpha
  return [acc[0], acc[1], acc[2], acc[3]];
}

function getEffectiveForegroundRGB(el, bgRGB) {
  try {
    const cs = getComputedStyle(el);
    const fg = parseCSSColorToRGBA(cs.color, [0, 0, 0, 1]);
    if (fg[3] >= 1) return [fg[0], fg[1], fg[2]];
    const blended = blendRGBA(fg, [...bgRGB, 1]);
    return [blended[0], blended[1], blended[2]];
  } catch {
    return [0, 0, 0]; // Fallback to black
  }
}

function extractElementContext(el) {
  try {
    const style = getComputedStyle(el);
    const type = el.tagName.toLowerCase();
    const fontSize = parseFloat(style.fontSize) || 16;
    const fontWeight = parseInt(style.fontWeight) || 400;
    return { type, fontSize, fontWeight };
  } catch {
    return { type: "div", fontSize: 16, fontWeight: 400 };
  }
}

// Check if element has a background gradient
function hasBackgroundGradient(el) {
  try {
    const cs = getComputedStyle(el);
    const bgImage = cs.backgroundImage;
    return bgImage && bgImage.includes("gradient");
  } catch {
    return false;
  }
}

// Extract average color from gradient for contrast calculation
function getGradientAverageColor(gradientString) {
  const rgbMatches = gradientString.match(/rgba?\([^)]+\)/g);
  const hexMatches = gradientString.match(/#[0-9a-fA-F]{3,6}/g);

  const colors = [];

  // Parse RGB/RGBA colors
  if (rgbMatches) {
    rgbMatches.forEach((str) => {
      const parsed = parseCSSColorToRGBA(str);
      if (parsed && parsed[3] > 0) {
        colors.push(parsed);
      }
    });
  }

  // Parse hex colors
  if (hexMatches) {
    hexMatches.forEach((hex) => {
      const parsed = parseCSSColorToRGBA(hex);
      if (parsed && parsed[3] > 0) {
        colors.push(parsed);
      }
    });
  }

  if (colors.length === 0) {
    return null;
  }

  // Use the darkest color (most conservative for light text on gradient)
  const luminances = colors.map((c) => relLuminance([c[0], c[1], c[2]]));
  const minLum = Math.min(...luminances);
  const minIdx = luminances.indexOf(minLum);

  return colors[minIdx];
}

// Check if element has a background image
function hasBackgroundImage(el) {
  try {
    const cs = getComputedStyle(el);
    const bgImage = cs.backgroundImage;
    return bgImage && bgImage !== "none" && !bgImage.includes("gradient");
  } catch {
    return false;
  }
}

// Check if element or its ancestors have background images
// Only returns true if element is actually visually over an image (not just in same tree)
function isTextOverImage(el) {
  try {
    // First, check if element itself has an explicit solid background
    // If it does, it's NOT "text over image" - it's text over that background
    const elCs = getComputedStyle(el);
    const elBg = parseCSSColorToRGBA(elCs.backgroundColor, [0, 0, 0, 0]);

    // If element has a solid background (alpha > 0.8), it's not "over image"
    if (elBg[3] > 0.8) {
      return false;
    }

    // Check if element itself has a background image
    if (hasBackgroundImage(el)) {
      // Element has its own background image - only treat as "over image" if bg is very transparent
      return elBg[3] < 0.3;
    }

    // Check immediate parent only (not ancestors far up)
    // Text is only "over image" if parent has image and element bg is transparent
    const parent = el.parentElement;
    if (parent && hasBackgroundImage(parent)) {
      // Parent has background image - check if element's bg is transparent enough
      return elBg[3] < 0.3;
    }

    // Don't check further ancestors - too likely to be false positives
    return false;
  } catch {
    return false;
  }
}

// NON-DESTRUCTIVE: Apply text layer correction via inline CSS (no overlay elements)
// Preserves layout integrity by only modifying visual text nodes, not structural components
function applyTextLayerCorrection(el, fg, bg) {
  if (!el || !el.nodeType) {
    return 0;
  }

  const tagName = el.tagName.toLowerCase();
  const computed = getComputedStyle(el);

  // Define inline text elements (elements that can safely have display:inline)
  const inlineTags = [
    "span",
    "em",
    "strong",
    "b",
    "i",
    "u",
    "code",
    "small",
    "sub",
    "sup",
    "mark",
    "del",
    "ins",
    "a",
  ];
  const isInlineElement = inlineTags.includes(tagName);

  // Define block/interactive elements (elements that must preserve layout)
  const blockTags = [
    "div",
    "p",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "li",
    "td",
    "th",
    "section",
    "article",
    "aside",
    "header",
    "footer",
    "nav",
    "main",
  ];
  const interactiveTags = ["button", "input", "select", "textarea", "label"];
  const isBlockElement = blockTags.includes(tagName);
  const isInteractiveTag =
    interactiveTags.includes(tagName) || el.getAttribute("role") === "button";
  // Check if element is interactive (use the isInteractiveElement function defined in this file)
  const isInteractiveEl =
    isInteractiveTag ||
    (typeof isInteractiveElement === "function"
      ? isInteractiveElement(el)
      : false);
  const isStructuralElement = isBlockElement || isInteractiveEl;

  // CACHE ORIGINAL LAYOUT STYLES before making any changes
  if (!el.hasAttribute("data-ai-original-display")) {
    const originalDisplay = computed.display || "";
    el.setAttribute("data-ai-original-display", originalDisplay);
  }

  if (!el.hasAttribute("data-ai-original-padding")) {
    const originalPadding = computed.padding || "";
    el.setAttribute("data-ai-original-padding", originalPadding);
  }

  if (!el.hasAttribute("data-ai-original-border")) {
    const originalBorder = computed.border || "";
    el.setAttribute("data-ai-original-border", originalBorder);
  }

  if (!el.hasAttribute("data-ai-original-transition")) {
    const originalTransition = computed.transition || "";
    el.setAttribute("data-ai-original-transition", originalTransition);
  }

  // CRITICAL: Only adjust text color - never add backgrounds or modify structure
  // Apply foreground color only
  if (fg) {
    el.style.setProperty("color", fg, "important");
  }

  // NEVER add or modify background colors
  // NEVER modify display, padding, margin, box-shadow, or any layout properties

  // Calculate and return contrast
  const fgRGB = parseCSSColorToRGBA(fg, [0, 0, 0]).slice(0, 3);
  const bgRGB = bg
    ? parseCSSColorToRGBA(bg, [255, 255, 255]).slice(0, 3)
    : [255, 255, 255];
  const newContrast = wcagContrast(fgRGB, bgRGB);

  return newContrast;
}

// Calculate brightness from RGB color string
function calculateBrightness(colorStr) {
  const rgbMatch = colorStr.match(/\d+/g);
  if (!rgbMatch || rgbMatch.length < 3) return 255; // Default to bright

  const rgb = rgbMatch.slice(0, 3).map(Number);
  // Use standard brightness formula: 0.299*R + 0.587*G + 0.114*B
  return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
}

// Check if element has an explicit background (not transparent/inherited)
function hasExplicitBackground(el) {
  try {
    const cs = getComputedStyle(el);

    // Check if element has a gradient (counts as explicit background)
    if (hasBackgroundGradient(el)) {
      return true;
    }

    // Check if element has its own background image (counts as explicit background)
    if (hasBackgroundImage(el)) {
      return true;
    }

    // Check if background color is solid (alpha > 0.7)
    const bg = parseCSSColorToRGBA(cs.backgroundColor, [0, 0, 0, 0]);

    // If background is very opaque, it's an explicit background
    if (bg[3] > 0.7) {
      return true;
    }

    // Check if background is set to a specific color (not transparent/rgba with low alpha)
    const bgColor = cs.backgroundColor;
    if (
      bgColor &&
      bgColor !== "transparent" &&
      bgColor !== "rgba(0, 0, 0, 0)"
    ) {
      // If it's a solid color (rgb or hex), it's explicit
      if (bgColor.startsWith("rgb(") && !bgColor.includes("rgba")) {
        return true;
      }
      // If it's rgba with high alpha, it's explicit
      if (bgColor.startsWith("rgba(") && bg[3] > 0.7) {
        return true;
      }
    }

    // CRITICAL: Elements with borders are likely meant to have backgrounds
    // Check if element has visible borders (indicates it's a button/box element)
    const borderWidth = cs.borderWidth;
    const borderStyle = cs.borderStyle;
    const borderColor = cs.borderColor;

    // If element has a visible border, it should be treated as having a background area
    // This prevents removing backgrounds from menu items, buttons, etc.
    if (
      borderWidth &&
      borderWidth !== "0px" &&
      borderStyle &&
      borderStyle !== "none" &&
      borderColor &&
      borderColor !== "transparent" &&
      borderColor !== "rgba(0, 0, 0, 0)"
    ) {
      // Element has a border - check if it's a substantial border (not just 1px)
      const borderWidthNum = parseFloat(borderWidth);
      if (borderWidthNum >= 1) {
        // This element likely should have a background - preserve any existing background
        // Even if current background is transparent, don't remove it
        return true;
      }
    }

    return false;
  } catch {
    return false;
  }
}

// Button hover state correction

// Global hover stylesheet for corrections
let buttonHoverSheet = null;
let buttonHoverCounter = 0;

function getOrCreateButtonHoverSheet() {
  if (!buttonHoverSheet) {
    const style = document.createElement("style");
    style.id = "ai-button-hover-fixes";
    document.head.appendChild(style);
    buttonHoverSheet = style.sheet;
    console.log("📋 Created button hover stylesheet");
  }
  return buttonHoverSheet;
}

function isInteractiveElement(el) {
  // Check if element is truly interactive/hoverable (clickable elements only)
  const tagName = el.tagName.toLowerCase();
  const classListStr = el.classList.toString().toLowerCase();
  const role = el.getAttribute("role");
  const href = el.getAttribute("href");
  const id = el.getAttribute("id") || "";
  const idLower = id.toLowerCase();

  // Only detect elements that are actually clickable/interactive:
  // 1. Buttons (actual button tags, or anchor tags with button/btn classes, or role="button")
  // 2. Links (anchor tags - only if they have href or are actually clickable)
  // 3. Tabs (only if they're anchor tags or have role="tab")
  // 4. Menu items (only if they're anchor tags or have role="menuitem")
  // 5. Menu buttons (hamburger menus, menu toggles, etc.)
  // 6. Call-to-action buttons (CTA, call-to-action, etc.)
  // 7. Elements with onclick handlers
  // 8. Elements with cursor: pointer style

  // Don't apply hover to text-only elements like SPAN, P, LI, H1-H6, etc. unless they're inside clickable elements

  const isButton =
    tagName === "button" ||
    (tagName === "a" &&
      (classListStr.includes("btn") || classListStr.includes("button"))) ||
    role === "button";

  // Only anchor tags are links (they're clickable by nature)
  // Don't treat other elements as links just because they have "link" in class name
  const isLink = tagName === "a";

  // Tabs: only if they're anchor tags or have explicit tab role
  const isTab =
    (tagName === "a" &&
      (role === "tab" ||
        classListStr.includes("tab") ||
        classListStr.includes("tm_pb_tab"))) ||
    role === "tab";

  // Menu items: only if they're anchor tags or have explicit menuitem role
  const isMenuItem =
    (tagName === "a" &&
      (role === "menuitem" || classListStr.includes("menu-item"))) ||
    role === "menuitem";

  // Menu buttons: hamburger menus, menu toggles, etc.
  const isMenuButton =
    classListStr.includes("menu-toggle") ||
    classListStr.includes("menu-button") ||
    classListStr.includes("hamburger") ||
    classListStr.includes("nav-toggle") ||
    idLower.includes("menu-toggle") ||
    idLower.includes("menu-button") ||
    idLower.includes("hamburger") ||
    idLower.includes("nav-toggle");

  // Call-to-action buttons
  const isCTA =
    classListStr.includes("cta") ||
    classListStr.includes("call-to-action") ||
    classListStr.includes("call-to-action-button") ||
    idLower.includes("cta") ||
    idLower.includes("call-to-action");

  // Elements with onclick handlers
  const hasOnClick = el.hasAttribute("onclick") || el.onclick !== null;

  // Elements with cursor: pointer style
  const computedStyle = getComputedStyle(el);
  const hasPointerCursor =
    computedStyle.cursor === "pointer" || computedStyle.cursor === "hand";

  // Check if anchor tag is inside a tab or menu container (parent has tab/menu classes)
  // This handles cases like <li class="tm_pb_tab"><a>...</a></li>
  const parent = el.parentElement;
  let isInsideTabOrMenu = false;
  if (tagName === "a" && parent) {
    const parentClasses = parent.classList.toString().toLowerCase();
    const parentTag = parent.tagName.toLowerCase();
    const grandParent = parent.parentElement;
    const grandParentClasses = grandParent
      ? grandParent.classList.toString().toLowerCase()
      : "";

    // Check if link is inside a tab container
    isInsideTabOrMenu =
      parentClasses.includes("tab") ||
      parentClasses.includes("tm_pb_tab") ||
      (parentTag === "li" &&
        (parentClasses.includes("tab") ||
          parentClasses.includes("tm_pb_tab"))) ||
      grandParentClasses.includes("tab") ||
      grandParentClasses.includes("tm_pb_tab") ||
      // Check if link is inside a menu/nav structure
      parentTag === "nav" ||
      (parentTag === "ul" &&
        (parentClasses.includes("menu") || parentClasses.includes("nav"))) ||
      grandParentClasses.includes("menu") ||
      grandParentClasses.includes("nav") ||
      grandParentClasses.includes("mega-menu");
  }

  // Only return true for truly interactive elements
  return (
    isButton ||
    isLink ||
    isTab ||
    isMenuItem ||
    isInsideTabOrMenu ||
    isMenuButton ||
    isCTA ||
    hasOnClick ||
    hasPointerCursor
  );
}

// Function to check and fix inactive tab states
async function fixInactiveTabStates(target, autoCorrect) {
  // Find all tab containers and their links
  // Look for common tab patterns: li.tab-control, li[class*="tab"], etc.
  const tabContainers = Array.from(
    document.querySelectorAll(
      'li.tab-control, li[class*="tab-control"], li[class*="tm_pb_tab"]'
    )
  );

  if (tabContainers.length === 0) {
    // Try alternative selectors - also check for li elements with tab classes
    const altContainers = Array.from(
      document.querySelectorAll('li[class*="tab"]')
    );
    if (altContainers.length > 0) {
      console.log(
        `📋 Found ${altContainers.length} tab containers (alternative pattern)`
      );
      const allTabLinks = [];
      altContainers.forEach((container) => {
        const link = container.querySelector("a");
        if (link) {
          allTabLinks.push({ link, container });
          console.log(
            `   📌 Tab: "${(link.textContent || "")
              .trim()
              .substring(
                0,
                40
              )}" in container with classes: ${container.classList.toString()}`
          );
        }
      });
      if (allTabLinks.length > 0) {
        await processTabLinks(
          allTabLinks.map((t) => t.link),
          target,
          autoCorrect,
          allTabLinks.map((t) => t.container)
        );
      }
      return;
    }

    // Try finding tab links directly
    const altTabs = Array.from(
      document.querySelectorAll(
        'a[href][class*="tab"], a[href][class*="tm_pb_tab"]'
      )
    );
    if (altTabs.length > 0) {
      console.log(`📋 Found ${altTabs.length} tab links (direct pattern)`);
      await processTabLinks(altTabs, target, autoCorrect);
    }
    return;
  }

  console.log(`📋 Found ${tabContainers.length} tab containers`);

  // Get all tab links from containers
  const allTabLinks = [];
  tabContainers.forEach((container) => {
    const link = container.querySelector("a");
    if (link) {
      allTabLinks.push({ link, container });
      console.log(
        `   📌 Tab: "${(link.textContent || "")
          .trim()
          .substring(
            0,
            40
          )}" in container with classes: ${container.classList.toString()}`
      );
    }
  });

  if (allTabLinks.length > 0) {
    console.log(
      `📋 Processing ${allTabLinks.length} tab links for inactive state correction...`
    );
    await processTabLinks(
      allTabLinks.map((t) => t.link),
      target,
      autoCorrect,
      allTabLinks.map((t) => t.container)
    );
  } else {
    console.log(`⚠️ No tab links found in ${tabContainers.length} containers`);
  }
}

// Process tab links and fix inactive states
async function processTabLinks(
  tabLinks,
  target,
  autoCorrect,
  containers = null
) {
  const processed = new Set();

  for (let i = 0; i < tabLinks.length; i++) {
    const tabLink = tabLinks[i];
    const container = containers ? containers[i] : tabLink.parentElement;

    if (processed.has(tabLink)) continue;
    processed.add(tabLink);

    try {
      // Check if container has active class (tab might be active)
      const containerClasses = container ? Array.from(container.classList) : [];
      const linkClasses = Array.from(tabLink.classList);
      const isCurrentlyActive =
        containerClasses.some((c) => c.toLowerCase().includes("active")) ||
        linkClasses.some((c) => c.toLowerCase().includes("active"));

      // Check current state contrast
      const currentBgRGBA = getEffectiveBackgroundRGBA(tabLink);
      const currentBg = currentBgRGBA.slice(0, 3);
      const currentFg = getEffectiveForegroundRGB(tabLink, currentBg);
      const currentCr = wcagContrast(currentFg, currentBg);

      // If currently active, simulate inactive state
      let inactiveBg, inactiveFg, inactiveCr;

      if (isCurrentlyActive && container) {
        // Temporarily remove active class to check inactive state
        const activeClasses = containerClasses.filter((c) =>
          c.toLowerCase().includes("active")
        );

        // Remove active classes
        activeClasses.forEach((c) => container.classList.remove(c));
        void container.offsetHeight; // Force reflow

        // Check inactive state
        const inactiveBgRGBA = getEffectiveBackgroundRGBA(tabLink);
        inactiveBg = inactiveBgRGBA.slice(0, 3);
        inactiveFg = getEffectiveForegroundRGB(tabLink, inactiveBg);
        inactiveCr = wcagContrast(inactiveFg, inactiveBg);

        // Restore active classes
        activeClasses.forEach((c) => container.classList.add(c));
        void container.offsetHeight;
      } else {
        // Already inactive, check current state
        inactiveBg = currentBg;
        inactiveFg = currentFg;
        inactiveCr = currentCr;
      }

      // Log the contrast check for debugging
      console.log(
        `   🔍 Tab "${(tabLink.textContent || "")
          .trim()
          .substring(0, 30)}": Current=${currentCr.toFixed(
          2
        )}:1, Inactive=${inactiveCr.toFixed(2)}:1, Target=${target.toFixed(
          2
        )}:1, Active=${isCurrentlyActive}`
      );

      // Check if inactive state needs correction
      if (inactiveCr < target) {
        console.log(
          `🚩 Inactive tab below threshold: ${inactiveCr.toFixed(
            2
          )}:1 (target: ${target.toFixed(2)}:1) - "${(tabLink.textContent || "")
            .trim()
            .substring(0, 30)}"`
        );

        if (autoCorrect) {
          // Determine best correction
          const hasExplicitBg = hasExplicitBackground(tabLink);
          const newFg = adjustColorToContrast(inactiveFg, inactiveBg, target);
          const fgCr = wcagContrast(newFg, inactiveBg);

          const blackCr = wcagContrast([0, 0, 0], inactiveBg);
          const whiteCr = wcagContrast([255, 255, 255], inactiveBg);

          let bestFg = inactiveFg;
          let bestCr = inactiveCr;

          if (whiteCr >= target && whiteCr > blackCr) {
            bestFg = [255, 255, 255];
            bestCr = whiteCr;
          } else if (blackCr >= target) {
            bestFg = [0, 0, 0];
            bestCr = blackCr;
          } else if (fgCr >= target) {
            bestFg = newFg;
            bestCr = fgCr;
          } else {
            // Use optimal color
            const bgLum = relLuminance(inactiveBg);
            bestFg = bgLum > 0.5 ? [0, 0, 0] : [255, 255, 255];
            bestCr = wcagContrast(bestFg, inactiveBg);
          }

          // Apply correction for inactive state
          // Store the correction so it can be applied when tab becomes inactive
          const bestFgStr = `rgb(${bestFg
            .map((v) => Math.round(v))
            .join(",")})`;
          tabLink.setAttribute("data-ai-inactive-fg", bestFgStr);
          tabLink.setAttribute("data-ai-inactive-target-cr", target.toFixed(2));
          tabLink.setAttribute("data-ai-inactive-fixed", "true");

          // Apply correction using multiple methods:
          // 1. Direct application if currently inactive
          if (!isCurrentlyActive) {
            tabLink.style.setProperty("color", bestFgStr, "important");
          }

          // 2. CSS rule for inactive state (if container exists)
          if (container) {
            const containerSelector = generateInactiveTabSelector(
              container,
              tabLink
            );
            applyInactiveTabCorrection(containerSelector, bestFg, target);

            // 3. Add mutation observer to watch for state changes
            setupTabStateObserver(tabLink, container, bestFg, target);
          }

          console.log(
            `✨ Fixed inactive tab: ${inactiveCr.toFixed(
              2
            )}:1 → ${bestCr.toFixed(2)}:1`
          );
        }
      }
    } catch (error) {
      console.warn(`⚠️ Error processing tab link:`, error);
    }
  }
}

// Generate CSS selector for inactive tab state
function generateInactiveTabSelector(container, link) {
  // Get all classes from container (including base classes)
  const allContainerClasses = Array.from(container.classList)
    .filter((c) => !c.startsWith("ai-"))
    .map((c) => c.replace(/\s+/g, "")); // Remove spaces

  // Create multiple selector variants to catch different active state patterns
  const selectors = [];

  // Pattern 1: Target when container doesn't have "active" in any class
  if (allContainerClasses.length > 0) {
    const baseClasses = allContainerClasses.join(".");
    selectors.push(
      `${container.tagName.toLowerCase()}.${baseClasses}:not([class*="active"]) > a`
    );
  }

  // Pattern 2: Target specific classes without active (for more specific targeting)
  const nonActiveClasses = allContainerClasses.filter(
    (c) => !c.toLowerCase().includes("active")
  );
  if (nonActiveClasses.length > 0) {
    const linkClasses = Array.from(link.classList)
      .filter((c) => !c.startsWith("ai-"))
      .join(".");
    let selector = `${container.tagName.toLowerCase()}.${nonActiveClasses.join(
      "."
    )}`;
    if (linkClasses) {
      selector += ` > a.${linkClasses}`;
    } else {
      selector += " > a";
    }
    selectors.push(selector);
  }

  // Pattern 3: Universal selector for this container type (fallback)
  if (allContainerClasses.length > 0) {
    const firstClass = allContainerClasses[0];
    selectors.push(
      `${container.tagName.toLowerCase()}.${firstClass}:not([class*="active"]) > a`
    );
  }

  // Return the most specific selector
  return (
    selectors[0] ||
    `${container.tagName.toLowerCase()}:not([class*="active"]) > a`
  );
}

// Apply CSS correction for inactive tab state
function applyInactiveTabCorrection(selector, fgColor, target) {
  // Get or create stylesheet for tab corrections
  let tabSheet = document.getElementById("ai-inactive-tab-corrections");
  if (!tabSheet) {
    tabSheet = document.createElement("style");
    tabSheet.id = "ai-inactive-tab-corrections";
    document.head.appendChild(tabSheet);
    console.log(`   📝 Created stylesheet for inactive tab corrections`);
  }

  // Generate multiple selector patterns to ensure we catch inactive tabs
  // Split the selector to create variations
  const baseSelector = selector.split(":not")[0].trim();
  const selectors = [
    selector, // Original selector
    `${baseSelector}:not(.active)`, // Simple :not(.active)
    `${baseSelector}:not([class*="active"])`, // Attribute selector
    selector.replace(/:not\(\[class\*="active"\]\)/, ":not(.active)"), // Convert attribute to class
  ].filter((s, i, arr) => arr.indexOf(s) === i && s.length > 0); // Remove duplicates and empty

  console.log(
    `   🎯 Generated ${selectors.length} selector variants for inactive tab correction`
  );

  selectors.forEach((sel, idx) => {
    try {
      // Check if this rule already exists
      const existingRules = tabSheet.sheet
        ? Array.from(tabSheet.sheet.cssRules)
        : [];
      const ruleExists = existingRules.some(
        (rule) =>
          rule.selectorText &&
          (rule.selectorText === sel ||
            rule.selectorText.includes(
              sel.split(":not")[0].split(">")[0].trim()
            ))
      );

      if (!ruleExists) {
        // Add CSS rule
        const cssRule = `${sel} {
          color: rgb(${fgColor.map((v) => Math.round(v)).join(",")}) !important;
        }`;

        if (tabSheet.sheet) {
          try {
            tabSheet.sheet.insertRule(cssRule, tabSheet.sheet.cssRules.length);
            console.log(
              `   ✅ [${idx + 1}/${selectors.length}] Added CSS rule: ${sel}`
            );
          } catch (insertError) {
            // If insertRule fails, try adding to textContent
            const currentContent = tabSheet.textContent || "";
            if (!currentContent.includes(sel)) {
              tabSheet.textContent = currentContent + cssRule + "\n";
              console.log(
                `   ✅ [${idx + 1}/${
                  selectors.length
                }] Added CSS rule (textContent): ${sel}`
              );
            }
          }
        } else {
          const currentContent = tabSheet.textContent || "";
          if (!currentContent.includes(sel)) {
            tabSheet.textContent = currentContent + cssRule + "\n";
            console.log(
              `   ✅ [${idx + 1}/${
                selectors.length
              }] Added CSS rule (textContent): ${sel}`
            );
          }
        }
      } else {
        console.log(
          `   ⏭️  [${idx + 1}/${selectors.length}] Rule already exists: ${sel}`
        );
      }
    } catch (error) {
      console.warn(
        `   ⚠️ [${idx + 1}/${
          selectors.length
        }] Failed to add CSS rule for selector "${sel}": ${error.message}`
      );
    }
  });
}

// Setup observer to watch for tab state changes and re-apply corrections
function setupTabStateObserver(tabLink, container, inactiveFgColor, target) {
  if (!container) return;

  // Check if observer already exists for this container
  if (container._aiTabObserver) return;

  // Create observer to watch for class changes on container
  const observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      if (
        mutation.type === "attributes" &&
        mutation.attributeName === "class"
      ) {
        // Container class changed - check if tab became inactive
        const isActive = Array.from(container.classList).some((c) =>
          c.toLowerCase().includes("active")
        );
        const storedInactiveFg = tabLink.getAttribute("data-ai-inactive-fg");

        if (!isActive && storedInactiveFg) {
          // Tab is now inactive - apply the stored correction
          const inactiveFg = parseCSSColorToRGBA(storedInactiveFg, [0, 0, 0]);
          if (inactiveFg) {
            tabLink.style.setProperty("color", storedInactiveFg, "important");

            // Verify contrast is still met
            const currentBgRGBA = getEffectiveBackgroundRGBA(tabLink);
            const currentBg = currentBgRGBA.slice(0, 3);
            const currentCr = wcagContrast(inactiveFg.slice(0, 3), currentBg);
            const targetCr = parseFloat(
              tabLink.getAttribute("data-ai-inactive-target-cr") ||
                target.toString()
            );

            if (currentCr < targetCr) {
              // Recalculate if background changed
              const newFg = adjustColorToContrast(
                inactiveFg.slice(0, 3),
                currentBg.slice(0, 3),
                targetCr
              );
              const newFgStr = `rgb(${newFg
                .map((v) => Math.round(v))
                .join(",")})`;
              tabLink.style.setProperty("color", newFgStr, "important");
              tabLink.setAttribute("data-ai-inactive-fg", newFgStr);
            }
          }
        }
      }
    });
  });

  // Start observing
  observer.observe(container, {
    attributes: true,
    attributeFilter: ["class"],
  });

  // Store observer reference
  container._aiTabObserver = observer;
}

// Generate a unique selector for a tab link
function generateTabSelector(link, parent) {
  const linkClasses = Array.from(link.classList)
    .filter((c) => c && !c.startsWith("ai-"))
    .join(".");
  const parentClasses = Array.from(parent.classList)
    .filter((c) => c && !c.includes("active"))
    .join(".");

  let selector = "";
  if (parentClasses) {
    selector = `${parent.tagName.toLowerCase()}.${parentClasses} > `;
  }
  if (linkClasses) {
    selector += `${link.tagName.toLowerCase()}.${linkClasses}`;
  } else {
    selector += link.tagName.toLowerCase();
  }

  return selector;
}

// Apply correction for a specific tab state (active/inactive)
function applyTabStateCorrection(
  link,
  parent,
  state,
  bgColor,
  fgColor,
  target
) {
  // Create a unique class for this tab's inactive state
  const uniqueId = `ai-tab-${state}-${Math.random().toString(36).substr(2, 9)}`;

  // Add class to parent or link to identify inactive state
  if (state === "inactive") {
    // For inactive state, we need to target when the tab is NOT active
    // Check if parent has active class - if so, we need to target :not(.active)
    const hasActive = Array.from(parent.classList).some((c) =>
      c.toLowerCase().includes("active")
    );

    if (hasActive) {
      // Tab is currently active - we need to apply styles for when it becomes inactive
      // Use a CSS rule that applies when parent doesn't have active class
      const parentClasses = Array.from(parent.classList).filter(
        (c) => !c.toLowerCase().includes("active")
      );
      const linkClasses = Array.from(link.classList).filter(
        (c) => !c.startsWith("ai-")
      );

      let selector = `${parent.tagName.toLowerCase()}`;
      if (parentClasses.length > 0) {
        selector += `.${parentClasses.join(".")}`;
      }
      selector += `:not(.active) > ${link.tagName.toLowerCase()}`;
      if (linkClasses.length > 0) {
        selector += `.${linkClasses.join(".")}`;
      }

      // Get or create stylesheet for tab state corrections
      let tabStateSheet = document.getElementById("ai-tab-state-corrections");
      if (!tabStateSheet) {
        tabStateSheet = document.createElement("style");
        tabStateSheet.id = "ai-tab-state-corrections";
        document.head.appendChild(tabStateSheet);
      }

      // Add CSS rule for inactive state
      let cssRule = `${selector} {`;
      if (fgColor) {
        cssRule += `color: rgb(${fgColor
          .map((v) => Math.round(v))
          .join(",")}) !important;`;
      }
      if (bgColor) {
        cssRule += `background-color: rgb(${bgColor
          .map((v) => Math.round(v))
          .join(",")}) !important;`;
      }
      cssRule += "}";

      tabStateSheet.textContent += cssRule + "\n";

      // Store the correction info
      link.setAttribute(
        `data-ai-${state}-fg`,
        fgColor ? `rgb(${fgColor.map((v) => Math.round(v)).join(",")})` : ""
      );
      link.setAttribute(
        `data-ai-${state}-bg`,
        bgColor ? `rgb(${bgColor.map((v) => Math.round(v)).join(",")})` : ""
      );
    } else {
      // Tab is already inactive - apply directly
      if (fgColor) {
        link.style.setProperty(
          "color",
          `rgb(${fgColor.map((v) => Math.round(v)).join(",")})`,
          "important"
        );
      }
      if (bgColor) {
        link.style.setProperty(
          "background-color",
          `rgb(${bgColor.map((v) => Math.round(v)).join(",")})`,
          "important"
        );
      }

      // Store the correction info
      link.setAttribute(
        `data-ai-${state}-fg`,
        fgColor ? `rgb(${fgColor.map((v) => Math.round(v)).join(",")})` : ""
      );
      link.setAttribute(
        `data-ai-${state}-bg`,
        bgColor ? `rgb(${bgColor.map((v) => Math.round(v)).join(",")})` : ""
      );
    }
  }
}

function fixButtonHoverState(
  el,
  originalFg,
  originalBg,
  correctedFg,
  correctedBg,
  target
) {
  console.log(`\n🎯 === STARTING HOVER CORRECTION ===`);

  // CRITICAL: Always read the stored corrected colors from data attributes FIRST
  // These were set in scanWithAI and represent the CORRECTED (high-contrast) state
  // This is the state we want to use as the "normal" state, NOT the original colors
  const storedNormalFg = el.getAttribute("data-ai-normal-fg");
  const storedNormalBg = el.getAttribute("data-ai-normal-bg");

  let actualCorrectedFg, actualCorrectedBg;

  if (storedNormalFg) {
    // Use stored corrected foreground color
    const parsed = parseCSSColorToRGBA(storedNormalFg, null);
    if (parsed) {
      actualCorrectedFg = parsed.slice(0, 3);
      console.log(
        `   📋 Using stored corrected FG from data attribute: ${storedNormalFg}`
      );
    } else {
      actualCorrectedFg = correctedFg.slice(0, 3);
      console.log(
        `   ⚠️  Failed to parse stored FG, using parameter: ${correctedFg}`
      );
    }
  } else {
    // Fallback: read from computed styles or use parameter
    const elStyles = getComputedStyle(el);
    const appliedFg = parseCSSColorToRGBA(elStyles.color, [0, 0, 0]);
    const appliedFgRGB = appliedFg.slice(0, 3);
    const originalFgRGB = originalFg.slice(0, 3);
    const fgDiff =
      Math.abs(appliedFgRGB[0] - originalFgRGB[0]) +
      Math.abs(appliedFgRGB[1] - originalFgRGB[1]) +
      Math.abs(appliedFgRGB[2] - originalFgRGB[2]);
    actualCorrectedFg = fgDiff > 10 ? appliedFgRGB : correctedFg.slice(0, 3);
    console.log(
      `   📋 No stored FG, using computed/parameter: rgb(${actualCorrectedFg.join(
        ","
      )})`
    );
  }

  if (storedNormalBg) {
    // Use stored corrected background color
    const parsed = parseCSSColorToRGBA(storedNormalBg, null);
    if (parsed && parsed[3] > 0.5) {
      actualCorrectedBg = parsed.slice(0, 3);
      console.log(
        `   📋 Using stored corrected BG from data attribute: ${storedNormalBg}`
      );
    } else {
      // Stored BG exists but is transparent, use parameter
      actualCorrectedBg = correctedBg.slice(0, 3);
      console.log(
        `   ⚠️  Stored BG is transparent, using parameter: ${correctedBg}`
      );
    }
  } else {
    // Fallback: read from computed styles
    const elStyles = getComputedStyle(el);
    const appliedBg = parseCSSColorToRGBA(
      elStyles.backgroundColor,
      [0, 0, 0, 0]
    );
    actualCorrectedBg =
      appliedBg[3] > 0.5 ? appliedBg.slice(0, 3) : correctedBg.slice(0, 3);
    console.log(
      `   📋 No stored BG, using computed/parameter: rgb(${actualCorrectedBg.join(
        ","
      )})`
    );
  }

  console.log(
    `   ✅ Using corrected colors as normal state - FG: rgb(${actualCorrectedFg.join(
      ","
    )}), BG: rgb(${actualCorrectedBg.join(",")})`
  );

  // CRITICAL: Always detect the effective background (including from parents)
  // This ensures we correctly handle elements with backgrounds from parent elements
  const elStyles = getComputedStyle(el);
  const currentBg = parseCSSColorToRGBA(elStyles.backgroundColor, [0, 0, 0, 0]);
  const effectiveBg = getEffectiveBackgroundRGBA(el);

  // Check if element has its own solid background
  const hasOwnBackground = currentBg[3] > 0.5;

  // CRITICAL: Store original border state to restore it later
  // Only modify borders if element originally had them
  const originalBorderWidth = elStyles.borderWidth;
  const originalBorderStyle = elStyles.borderStyle;
  const originalBorderColor = elStyles.borderColor;
  const hasOriginalBorder =
    originalBorderWidth &&
    originalBorderWidth !== "0px" &&
    originalBorderStyle &&
    originalBorderStyle !== "none" &&
    originalBorderColor &&
    originalBorderColor !== "transparent" &&
    originalBorderColor !== "rgba(0, 0, 0, 0)";

  // Store original border state in data attribute for hover handlers
  if (hasOriginalBorder) {
    el.setAttribute("data-ai-original-border-width", originalBorderWidth);
    el.setAttribute("data-ai-original-border-style", originalBorderStyle);
    el.setAttribute("data-ai-original-border-color", originalBorderColor);
  } else {
    // Ensure we know this element doesn't have a border
    el.setAttribute("data-ai-has-border", "false");
  }

  // Always use the effective background for contrast calculations
  // The effective background is what the user actually sees
  const finalEffectiveBgRGB = effectiveBg
    ? effectiveBg.slice(0, 3)
    : [255, 255, 255];

  // For buttons and interactive elements, if they visually have a background (even from parent),
  // we should treat them as having a background for hover states
  // Only pure text elements (links, spans) without any background should be text-only
  const tagName = el.tagName.toLowerCase();
  const isPureTextElement =
    (tagName === "a" || tagName === "span") && !hasOwnBackground;

  // Element has background if it has its own background OR if it's an interactive element that needs background handling
  // Interactive elements (buttons, etc.) should always have background handling even if background comes from parent
  const isInteractiveForBg =
    tagName === "button" ||
    el.getAttribute("role") === "button" ||
    (tagName === "a" &&
      (el.classList.toString().toLowerCase().includes("btn") ||
        el.classList.toString().toLowerCase().includes("button")));

  const hasBackground =
    hasOwnBackground || (isInteractiveForBg && finalEffectiveBgRGB);

  // For text-only elements (links without backgrounds), only adjust text color on hover
  // Don't add backgrounds unless element already has one
  const isTextOnly = !hasBackground && isPureTextElement;

  // Step 1: Try to detect original hover colors from CSS
  let originalHoverBg = null;
  let originalHoverFg = null;
  let hoverRuleFound = false;

  try {
    const classes = Array.from(el.classList);
    const allRules = [];
    Array.from(document.styleSheets).forEach((sheet) => {
      try {
        const rules = Array.from(sheet.cssRules || []);
        allRules.push(...rules);
      } catch (err) {
        // CORS or security error - skip this stylesheet
      }
    });

    const matchedHoverRules = allRules.filter((rule) => {
      if (!rule.selectorText) return false;
      const selector = rule.selectorText.toLowerCase();
      if (!selector.includes(":hover")) return false;

      for (const cls of classes) {
        if (selector.includes(`.${cls.toLowerCase()}:hover`)) {
          return true;
        }
      }
      return false;
    });

    if (matchedHoverRules.length > 0) {
      matchedHoverRules.forEach((rule) => {
        if (rule.style.backgroundColor) {
          const bgColor = rule.style.backgroundColor;
          originalHoverBg = parseCSSColorToRGBA(bgColor, null);
          if (originalHoverBg) {
            hoverRuleFound = true;
          }
        }
        if (rule.style.color) {
          const fgColor = rule.style.color;
          originalHoverFg = parseCSSColorToRGBA(fgColor, null);
        }
      });
    }
  } catch (err) {
    console.log(`   ❌ Error detecting hover styles: ${err.message}`);
  }

  // Use the actual corrected colors (from data attributes or parameters) as the base for all states
  // These represent the CORRECTED normal state, NOT the original state
  // CRITICAL: Always use the effective background (what user sees) for contrast calculations
  const correctedFgRGB = actualCorrectedFg;
  const correctedBgRGB = hasBackground
    ? actualCorrectedBg
    : finalEffectiveBgRGB;

  // CRITICAL: If element has a visual background (even from parent), ensure we store it
  // This ensures hover-out correctly restores to the right background
  const shouldStoreBg =
    hasBackground || (isInteractiveForBg && !isPureTextElement);

  console.log(
    `   🎯 Using corrected colors as base for hover calculations - FG: rgb(${correctedFgRGB.join(
      ","
    )}), BG: rgb(${correctedBgRGB.join(",")})`
  );

  // Only generate/adjust hover backgrounds if element has a background
  // For text-only elements, only adjust text color
  let adjustedHoverBg = correctedBgRGB;
  let adjustedHoverFg = correctedFgRGB;
  let finalHoverContrast = wcagContrast(correctedFgRGB, correctedBgRGB);

  if (hasBackground) {
    // Element has a background - adjust both background and text on hover
    // Use HSL to preserve hue while adjusting lightness for consistent hover
    // This ensures all buttons with same color get same hover effect

    // CRITICAL: Check the effective background behind the element to avoid matching it
    const effectiveBgLum = relLuminance(finalEffectiveBgRGB);
    const isPageBgLight = effectiveBgLum > 0.8; // Page background is light (white/light gray)

    const [h, s, l] = rgbToHsl(
      correctedBgRGB[0],
      correctedBgRGB[1],
      correctedBgRGB[2]
    );

    // Adjust lightness while preserving hue (keeps brand identity)
    // Note: l is 0-1, so we adjust by 0.12 (12%)
    // CRITICAL: For dark backgrounds, darken on hover (standard UX), don't lighten
    // For light backgrounds, darken on hover
    // NEVER lighten dark backgrounds to white - it makes buttons invisible on white pages
    let hoverL;
    if (l > 0.5) {
      // Light background - darken on hover
      hoverL = Math.max(0, l - 0.12);
    } else {
      // Dark background - darken on hover (standard UX pattern)
      // Only lighten if page background is also dark
      if (isPageBgLight) {
        // Page is light - darken button on hover to maintain visibility
        hoverL = Math.max(0, l - 0.15);
      } else {
        // Page is dark - can lighten slightly, but not too much
        hoverL = Math.min(0.85, l + 0.1); // Cap at 85% to avoid white
      }
    }

    const hoverBgRGB = hslToRgb(h, s, hoverL);
    originalHoverBg = [...hoverBgRGB, 1];

    if (!originalHoverFg) {
      originalHoverFg = [...correctedFg, 1];
    }

    // Step 3: Verify hover background meets contrast, adjust if needed
    const originalHoverBgRGB = originalHoverBg.slice(0, 3);
    adjustedHoverBg = [...originalHoverBgRGB];
    let hoverContrast = wcagContrast(correctedFgRGB, adjustedHoverBg);

    // CRITICAL: Never allow hover background to become white or very close to white
    const hoverBgLumCheck = relLuminance(adjustedHoverBg);
    if (
      hoverBgLumCheck > 0.9 ||
      (adjustedHoverBg[0] > 240 &&
        adjustedHoverBg[1] > 240 &&
        adjustedHoverBg[2] > 240)
    ) {
      // Hover background is too light - darken it instead
      const [hh, ss, ll] = rgbToHsl(
        adjustedHoverBg[0],
        adjustedHoverBg[1],
        adjustedHoverBg[2]
      );
      const darkenedL = Math.max(0, ll - 0.2); // Darken significantly
      adjustedHoverBg = hslToRgb(hh, ss, darkenedL);
      hoverContrast = wcagContrast(correctedFgRGB, adjustedHoverBg);
    }

    // If contrast not met, adjust lightness more using HSL
    if (hoverContrast < target) {
      const [hh, ss, ll] = rgbToHsl(
        adjustedHoverBg[0],
        adjustedHoverBg[1],
        adjustedHoverBg[2]
      );
      let newL = ll;
      let iterations = 0;

      while (hoverContrast < target && iterations < 10) {
        // Always darken if contrast isn't met (never lighten to white)
        newL = Math.max(0, newL - 0.05);

        adjustedHoverBg = hslToRgb(hh, ss, newL);
        hoverContrast = wcagContrast(correctedFgRGB, adjustedHoverBg);
        iterations++;

        if (newL <= 0) break;
      }
    }

    // Hover color already generated via HSL - it's consistent and preserves brand hue

    // Step 5: Ensure hover state meets contrast target
    // CRITICAL: Calculate hover colors that ALWAYS meet the target contrast
    // First, determine the optimal text color based on hover background
    const hoverBgLum = relLuminance(adjustedHoverBg);
    const isDarkBg = hoverBgLum < 0.5;

    // For hover, we want a noticeable difference from normal state
    // But we MUST ensure contrast meets the target (which can be very high at comfort scale 1.0)

    // Step 1: Choose optimal text color for the hover background
    // For dark backgrounds: use white text
    // For light backgrounds: use black text
    let optimalHoverFg = isDarkBg ? [255, 255, 255] : [0, 0, 0];
    let optimalContrast = wcagContrast(optimalHoverFg, adjustedHoverBg);

    // Step 2: If optimal color doesn't meet target, adjust the hover background
    // This ensures we ALWAYS meet the target contrast, even at 24:1
    if (optimalContrast < target) {
      // Need to increase contrast - adjust background to be more extreme
      let attempts = 0;
      const maxAttempts = 20; // More attempts for very high targets

      while (optimalContrast < target && attempts < maxAttempts) {
        if (isDarkBg) {
          // Darken the background further for white text
          adjustedHoverBg = [
            Math.max(0, adjustedHoverBg[0] - 10),
            Math.max(0, adjustedHoverBg[1] - 10),
            Math.max(0, adjustedHoverBg[2] - 10),
          ];
          optimalHoverFg = [255, 255, 255];
        } else {
          // Lighten the background further for black text
          adjustedHoverBg = [
            Math.min(255, adjustedHoverBg[0] + 10),
            Math.min(255, adjustedHoverBg[1] + 10),
            Math.min(255, adjustedHoverBg[2] + 10),
          ];
          optimalHoverFg = [0, 0, 0];
        }

        optimalContrast = wcagContrast(optimalHoverFg, adjustedHoverBg);
        attempts++;

        // Safety: prevent infinite loops
        if (
          (adjustedHoverBg[0] === 0 &&
            adjustedHoverBg[1] === 0 &&
            adjustedHoverBg[2] === 0) ||
          (adjustedHoverBg[0] >= 255 &&
            adjustedHoverBg[1] >= 255 &&
            adjustedHoverBg[2] >= 255)
        ) {
          break;
        }
      }

      // If still below target after adjustments, use pure black/white
      if (optimalContrast < target) {
        if (isDarkBg) {
          adjustedHoverBg = [0, 0, 0]; // Pure black background
          optimalHoverFg = [255, 255, 255]; // Pure white text
        } else {
          adjustedHoverBg = [255, 255, 255]; // Pure white background
          optimalHoverFg = [0, 0, 0]; // Pure black text
        }
        optimalContrast = wcagContrast(optimalHoverFg, adjustedHoverBg);
      }
    }

    // Step 3: Now that we have colors that meet target, try to add subtle variation
    // But ONLY if it still meets the target contrast
    adjustedHoverFg = optimalHoverFg;
    finalHoverContrast = optimalContrast;

    // Try to add a subtle difference from normal state (if target allows)
    // Only do this if we have significant headroom above the target
    if (finalHoverContrast > target * 1.2) {
      // We have headroom - try to add subtle variation
      if (isDarkBg) {
        // Try slightly off-white for subtle difference
        const testFg = [250, 250, 250];
        const testContrast = wcagContrast(testFg, adjustedHoverBg);
        if (testContrast >= target) {
          adjustedHoverFg = testFg;
          finalHoverContrast = testContrast;
        }
      } else {
        // Try slightly off-black for subtle difference
        const testFg = [10, 10, 10];
        const testContrast = wcagContrast(testFg, adjustedHoverBg);
        if (testContrast >= target) {
          adjustedHoverFg = testFg;
          finalHoverContrast = testContrast;
        }
      }
    }

    // Final verification: ensure we meet target (should already be met from above logic)
    if (finalHoverContrast < target) {
      console.warn(
        `   ⚠️  Hover contrast ${finalHoverContrast.toFixed(
          2
        )}:1 still below target ${target.toFixed(2)}:1 after all adjustments`
      );
      // Last resort: use pure black/white
      const finalBgLum = relLuminance(adjustedHoverBg);
      if (finalBgLum < 0.5) {
        adjustedHoverBg = [0, 0, 0];
        adjustedHoverFg = [255, 255, 255];
      } else {
        adjustedHoverBg = [255, 255, 255];
        adjustedHoverFg = [0, 0, 0];
      }
      finalHoverContrast = wcagContrast(adjustedHoverFg, adjustedHoverBg);
      console.log(
        `   🔧 Forced pure black/white for hover: ${finalHoverContrast.toFixed(
          2
        )}:1`
      );
    }

    console.log(
      `   ✅ Hover colors calculated: FG=${rgbToStr(
        adjustedHoverFg
      )}, BG=${rgbToStr(
        adjustedHoverBg
      )}, Contrast=${finalHoverContrast.toFixed(2)}:1 (target: ${target.toFixed(
        2
      )}:1)`
    );
  } else {
    // Text-only element - only adjust text color on hover (no background changes)
    // USER REQUEST: Always lighten the text color slightly on hover to show difference
    const currentContrast = wcagContrast(correctedFgRGB, correctedBgRGB);

    // Lighten the corrected foreground color by 15-20% to make it visibly different
    const lightenAmount = 0.15; // Lighten by 15%
    adjustedHoverFg = [
      Math.min(
        255,
        Math.round(
          correctedFgRGB[0] + (255 - correctedFgRGB[0]) * lightenAmount
        )
      ),
      Math.min(
        255,
        Math.round(
          correctedFgRGB[1] + (255 - correctedFgRGB[1]) * lightenAmount
        )
      ),
      Math.min(
        255,
        Math.round(
          correctedFgRGB[2] + (255 - correctedFgRGB[2]) * lightenAmount
        )
      ),
    ];

    // Verify hover text meets contrast target
    finalHoverContrast = wcagContrast(adjustedHoverFg, correctedBgRGB);

    // If lightened version doesn't meet contrast, try a smaller lightening amount
    if (finalHoverContrast < target) {
      const smallerLightenAmount = 0.08; // Try 8% lightening
      adjustedHoverFg = [
        Math.min(
          255,
          Math.round(
            correctedFgRGB[0] + (255 - correctedFgRGB[0]) * smallerLightenAmount
          )
        ),
        Math.min(
          255,
          Math.round(
            correctedFgRGB[1] + (255 - correctedFgRGB[1]) * smallerLightenAmount
          )
        ),
        Math.min(
          255,
          Math.round(
            correctedFgRGB[2] + (255 - correctedFgRGB[2]) * smallerLightenAmount
          )
        ),
      ];
      finalHoverContrast = wcagContrast(adjustedHoverFg, correctedBgRGB);

      // If still doesn't meet contrast, use same color as normal (no hover change)
      // This prevents jarring color jumps for text-only elements
      if (finalHoverContrast < target) {
        adjustedHoverFg = correctedFgRGB;
        finalHoverContrast = currentContrast;
      }
    }
  }

  // Verify the normal color meets contrast before storing
  // This ensures we always store a color that meets the target contrast
  const normalContrast = wcagContrast(correctedFgRGB, correctedBgRGB);
  let verifiedNormalFg = correctedFgRGB;

  if (normalContrast < target) {
    // If normal color doesn't meet contrast, adjust it
    verifiedNormalFg = adjustColorToContrast(
      correctedFgRGB,
      correctedBgRGB,
      target
    );
    const verifiedContrast = wcagContrast(verifiedNormalFg, correctedBgRGB);

    if (verifiedContrast < target) {
      // If still below target, use optimal color
      const bgLum = relLuminance(correctedBgRGB);
      verifiedNormalFg = bgLum > 0.5 ? [0, 0, 0] : [255, 255, 255];
    }
  }

  // CRITICAL: Use the ACTUAL corrected colors from data attributes (set in scanWithAI)
  // If they exist AND meet contrast, use them AS-IS. Do NOT recalculate.
  // This preserves the corrected colors that were already verified and applied.
  const storedCorrectedFg = el.getAttribute("data-ai-normal-fg");
  const storedCorrectedBg = el.getAttribute("data-ai-normal-bg");

  let finalCorrectedFgRGB;
  let finalCorrectedBgRGB;
  let finalNormalFg;

  if (storedCorrectedFg) {
    // We have a stored corrected foreground - use it if it meets contrast
    const storedFgParsed = parseCSSColorToRGBA(storedCorrectedFg, null);
    if (storedFgParsed) {
      finalCorrectedFgRGB = storedFgParsed.slice(0, 3);
      finalNormalFg = finalCorrectedFgRGB;

      // Determine the background to check contrast against
      if (storedCorrectedBg) {
        const storedBgParsed = parseCSSColorToRGBA(storedCorrectedBg, null);
        if (storedBgParsed) {
          finalCorrectedBgRGB = storedBgParsed.slice(0, 3);
        } else {
          finalCorrectedBgRGB = correctedBgRGB;
        }
      } else {
        finalCorrectedBgRGB = correctedBgRGB;
      }

      // Check if stored color meets contrast - if yes, use it as-is
      const storedContrast = wcagContrast(
        finalCorrectedFgRGB,
        finalCorrectedBgRGB
      );
      if (storedContrast >= target) {
        console.log(
          `   ✅ Using stored corrected FG (${storedCorrectedFg}) - contrast: ${storedContrast.toFixed(
            2
          )}:1`
        );
        // Use stored color as-is, no recalculation needed
      } else {
        console.warn(
          `   ⚠️  Stored FG contrast ${storedContrast.toFixed(
            2
          )}:1 < target ${target.toFixed(2)}:1, recalculating...`
        );
        // Only recalculate if stored color doesn't meet contrast
        finalNormalFg = adjustColorToContrast(
          finalCorrectedFgRGB,
          finalCorrectedBgRGB,
          target
        );
        const recalcContrast = wcagContrast(finalNormalFg, finalCorrectedBgRGB);
        if (recalcContrast < target) {
          const bgLum = relLuminance(finalCorrectedBgRGB);
          finalNormalFg = bgLum > 0.5 ? [0, 0, 0] : [255, 255, 255];
        }
        finalCorrectedFgRGB = finalNormalFg;
      }
    } else {
      // Failed to parse stored color, use calculated
      finalCorrectedFgRGB = verifiedNormalFg;
      finalNormalFg = verifiedNormalFg;
      finalCorrectedBgRGB =
        storedCorrectedBg && hasBackground
          ? parseCSSColorToRGBA(storedCorrectedBg, null)?.slice(0, 3) ||
            correctedBgRGB
          : correctedBgRGB;
    }
  } else {
    // No stored color - use calculated values
    finalCorrectedFgRGB = verifiedNormalFg;
    finalNormalFg = verifiedNormalFg;
    finalCorrectedBgRGB =
      storedCorrectedBg && hasBackground
        ? parseCSSColorToRGBA(storedCorrectedBg, null)?.slice(0, 3) ||
          correctedBgRGB
        : correctedBgRGB;

    // Verify contrast
    const finalNormalContrast = wcagContrast(
      finalCorrectedFgRGB,
      finalCorrectedBgRGB
    );
    if (finalNormalContrast < target) {
      finalNormalFg = adjustColorToContrast(
        finalCorrectedFgRGB,
        finalCorrectedBgRGB,
        target
      );
      const finalContrast = wcagContrast(finalNormalFg, finalCorrectedBgRGB);
      if (finalContrast < target) {
        const bgLum = relLuminance(finalCorrectedBgRGB);
        finalNormalFg = bgLum > 0.5 ? [0, 0, 0] : [255, 255, 255];
      }
      finalCorrectedFgRGB = finalNormalFg;
    }
  }

  // Store hover colors - include background if element has one OR if it's interactive with visual background
  // Validate that adjustedHoverBg doesn't contain NaN values
  let hoverBgStr = null;
  if (hasBackground && adjustedHoverBg && adjustedHoverBg.length >= 3) {
    const isValid = adjustedHoverBg.every(
      (v) => !isNaN(v) && isFinite(v) && v >= 0 && v <= 255
    );
    if (isValid) {
      hoverBgStr = `rgb(${adjustedHoverBg
        .map((v) => Math.round(Math.max(0, Math.min(255, v))))
        .join(",")})`;
    } else {
      // Fallback: use corrected background if hover calculation failed
      console.warn(
        `   ⚠️ Invalid hover BG calculated, using corrected BG as fallback`
      );
      hoverBgStr = `rgb(${correctedBgRGB.map((v) => Math.round(v)).join(",")})`;
    }
  }
  const hoverFgStr = `rgb(${adjustedHoverFg
    .map((v) => Math.round(Math.max(0, Math.min(255, v))))
    .join(",")})`;

  // CRITICAL: Always store the effective background (what user sees) as the normal background
  // This includes backgrounds from parent elements - we need to store it to restore correctly
  const normalBgStr = shouldStoreBg
    ? `rgb(${finalCorrectedBgRGB.map((v) => Math.round(v)).join(",")})`
    : null;
  const normalFgStr = `rgb(${finalNormalFg
    .map((v) => Math.round(v))
    .join(",")})`;

  // Update correctedFgRGB to use the verified color for consistency
  const verifiedCorrectedFgRGB = finalNormalFg;

  // CRITICAL: Always update the stored corrected colors to ensure they're current
  // This overwrites any previous values with the verified corrected colors
  // ALWAYS store the effective background (even if from parent) so hover-out can restore correctly
  // Only store hover background if it's valid (not NaN)
  if (hoverBgStr && !hoverBgStr.includes("NaN")) {
    el.setAttribute("data-ai-hover-bg", hoverBgStr);
  } else if (hoverBgStr && hoverBgStr.includes("NaN")) {
    // Remove invalid hover background attribute
    el.removeAttribute("data-ai-hover-bg");
  }
  el.setAttribute("data-ai-hover-fg", hoverFgStr);
  if (normalBgStr) {
    el.setAttribute("data-ai-normal-bg", normalBgStr);
    console.log(
      `   💾 Stored effective background (may be from parent): ${normalBgStr}`
    );
  } else {
    // Even for text-only, store the effective background for contrast calculations
    el.setAttribute(
      "data-ai-effective-bg",
      `rgb(${finalEffectiveBgRGB.map((v) => Math.round(v)).join(",")})`
    );
  }
  el.setAttribute("data-ai-normal-fg", normalFgStr);

  console.log(
    `   💾 Stored/updated corrected colors in fixButtonHoverState - FG: ${normalFgStr}, BG: ${
      normalBgStr || "effective: " + `rgb(${finalEffectiveBgRGB.join(",")})`
    }`
  );

  // CRITICAL: Apply the corrected normal colors immediately to lock them in
  // This ensures the element stays in its corrected state and doesn't revert to original
  // The normal state IS the corrected state - we never want to show original colors
  el.style.setProperty("color", normalFgStr, "important");

  // CRITICAL: If element has a visual background (even from parent), apply it as inline style
  // This ensures the background persists and doesn't change when parent styles change
  if (shouldStoreBg && normalBgStr) {
    el.style.setProperty("background-color", normalBgStr, "important");
    console.log(
      `   🔒 Applied corrected normal state immediately - FG: ${normalFgStr}, BG: ${normalBgStr} (locked in)`
    );
  } else {
    console.log(
      `   🔒 Applied corrected normal state immediately - FG: ${normalFgStr}, BG: (effective from parent)`
    );
  }
  void el.offsetHeight; // Force reflow to ensure styles are applied

  // Use JavaScript event listeners for hover to override inline !important styles
  const hoverIn = async (event) => {
    // Prevent duplicate hover-in calls with more robust checking
    const now = Date.now();
    if (el._aiHoverInProcessing && now - el._aiHoverInProcessing < 200) {
      console.log(
        `   ⏭️  Skipping duplicate hover-in (last: ${
          now - el._aiHoverInProcessing
        }ms ago)`
      );
      return;
    }
    el._aiHoverInProcessing = now;

    const elementInfo = `${el.tagName} "${(el.textContent || "")
      .trim()
      .substring(0, 30)}"`;
    console.log(`🖱️  [HOVER IN] ${elementInfo}`);

    // CRITICAL: Stop event propagation FIRST to prevent other handlers from interfering
    if (event) {
      event.stopPropagation();
      event.stopImmediatePropagation();
    }

    // Get current state before applying hover (for logging only)
    const beforeBg = getEffectiveBackgroundRGBA(el);
    const beforeFg = parseCSSColorToRGBA(getComputedStyle(el).color, [0, 0, 0]);
    const beforeBgRGB = beforeBg ? beforeBg.slice(0, 3) : correctedBgRGB;
    const beforeFgRGB = beforeFg.slice(0, 3);
    const beforeContrast = wcagContrast(beforeFgRGB, beforeBgRGB);
    console.log(
      `   📊 Before hover: FG=${rgbToStr(beforeFgRGB)}, BG=${rgbToStr(
        beforeBgRGB
      )}, Contrast=${beforeContrast.toFixed(2)}:1`
    );

    // CRITICAL: Don't restore normal state here - if we're already in hover state,
    // that's fine. Just apply the hover styles directly. The hover-out handler
    // will restore normal state when needed.

    // CRITICAL: Remove any CSS classes that might have hover styles
    // This prevents CSS :hover rules from overriding our JavaScript styles
    const hoverClass = el.getAttribute("data-ai-hover-class");
    if (hoverClass) {
      // Temporarily remove and re-add to trigger CSS
      el.classList.remove(hoverClass);
      void el.offsetHeight;
      el.classList.add(hoverClass);
      void el.offsetHeight;
    }

    // CRITICAL: Apply hover styles immediately and reliably
    // Disable transitions first to prevent interference
    const originalTransition =
      el.style.transition || getComputedStyle(el).transition;
    if (originalTransition && originalTransition !== "none") {
      el.style.transition = "none";
    }

    // CRITICAL: Check data attributes as fallback in case variables aren't set
    const finalHoverFg = hoverFgStr || 
      el.getAttribute("data-ai-hover-fg") || 
      el.getAttribute("data-hover-fg") ||
      el.getAttribute("data-ai-normal-fg") ||
      normalFgStr;
    const finalHoverBg = hoverBgStr || 
      el.getAttribute("data-ai-hover-bg") || 
      el.getAttribute("data-hover-bg") ||
      (hasBackground ? normalBgStr : null);

    // Remove any conflicting styles first
    el.style.removeProperty("color");
    el.style.removeProperty("background-color");
    void el.offsetHeight;

    // Apply hover foreground with !important (even if same as normal - ensures it's applied)
    el.style.setProperty("color", finalHoverFg, "important");
    void el.offsetHeight;
    console.log(`   🎨 Applied hover FG: ${finalHoverFg}`);

    // Only set background if element has one and finalHoverBg is valid
    if (hasBackground && finalHoverBg && !finalHoverBg.includes("NaN")) {
      // Validate the RGB string format
      const rgbMatch = finalHoverBg.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
      if (rgbMatch) {
        // Remove existing background first
        el.style.removeProperty("background-color");
        void el.offsetHeight;

        // Apply with !important (even if same as normal - ensures it's applied)
        el.style.setProperty("background-color", finalHoverBg, "important");
        void el.offsetHeight;

        console.log(`   🎨 Applied hover BG: ${finalHoverBg}`);
      } else {
        console.warn(
          `   ⚠️ Invalid hover BG format: ${finalHoverBg}, skipping background change`
        );
        el.style.removeProperty("background-color");
      }
    } else {
      // Remove any background that might have been accidentally applied
      el.style.removeProperty("background-color");
      console.log(`   🎨 No hover BG (text-only element or invalid)`);
    }

    // Restore transitions after a short delay
    if (originalTransition && originalTransition !== "none") {
      setTimeout(() => {
        el.style.transition = originalTransition;
      }, 100);
    }

    // Force multiple reflows and verify styles are actually applied
    void el.offsetHeight;
    void el.offsetHeight;
    void el.offsetHeight;

    // Verify synchronously with forced reflows
    const hoverFgParsed = parseCSSColorToRGBA(hoverFgStr, null);
    const hoverFgRGB = hoverFgParsed ? hoverFgParsed.slice(0, 3) : null;

    // Read computed styles after forced reflows
    const computedFg = parseCSSColorToRGBA(
      getComputedStyle(el).color,
      [0, 0, 0]
    );
    const computedFgRGB = computedFg.slice(0, 3);

    // If foreground doesn't match, force it again (up to 5 attempts)
    let fgApplied = false;
    if (hoverFgRGB) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const fgDiff =
          Math.abs(computedFgRGB[0] - hoverFgRGB[0]) +
          Math.abs(computedFgRGB[1] - hoverFgRGB[1]) +
          Math.abs(computedFgRGB[2] - hoverFgRGB[2]);

        if (fgDiff < 5) {
          fgApplied = true;
          break;
        }

        // Force apply again
        el.style.setProperty("color", hoverFgStr, "important");
        el.style.color = hoverFgStr;
        void el.offsetHeight;
        void el.offsetHeight;
        void el.offsetHeight;

        // Re-read
        const recheckFg = parseCSSColorToRGBA(
          getComputedStyle(el).color,
          [0, 0, 0]
        );
        computedFgRGB[0] = recheckFg[0];
        computedFgRGB[1] = recheckFg[1];
        computedFgRGB[2] = recheckFg[2];
      }

      if (!fgApplied) {
        console.warn(
          `   ⚠️  Hover FG not applied after 5 attempts (computed: ${rgbToStr(
            computedFgRGB
          )}, expected: ${rgbToStr(hoverFgRGB)})`
        );
        // Use the hover color we want for contrast calculation anyway
      }
    }

    // Determine background for contrast calculation
    let afterBgRGB;
    if (hasBackground && hoverBgStr && !hoverBgStr.includes("NaN")) {
      const hoverBgParsed = parseCSSColorToRGBA(hoverBgStr, null);
      if (
        hoverBgParsed &&
        hoverBgParsed.every((v) => !isNaN(v) && isFinite(v))
      ) {
        afterBgRGB = hoverBgParsed.slice(0, 3);

        // Verify background was applied
        const computedBg = parseCSSColorToRGBA(
          getComputedStyle(el).backgroundColor,
          [0, 0, 0, 0]
        );
        if (computedBg[3] > 0.5) {
          const computedBgRGB = computedBg.slice(0, 3);
          const bgDiff =
            Math.abs(computedBgRGB[0] - hoverBgParsed[0]) +
            Math.abs(computedBgRGB[1] - hoverBgParsed[1]) +
            Math.abs(computedBgRGB[2] - hoverBgParsed[2]);

          if (bgDiff > 5) {
            console.warn(
              `   ⚠️  Hover BG not applied correctly (computed: ${rgbToStr(
                computedBgRGB
              )}, expected: ${rgbToStr(hoverBgParsed.slice(0, 3))})`
            );

            // CRITICAL: Disable transitions temporarily to force background application
            const originalTransition =
              el.style.transition || getComputedStyle(el).transition;
            if (originalTransition && originalTransition !== "none") {
              el.style.transition = "none";
              console.log(
                `   ⚙️  Temporarily disabled transitions for reliable hover BG application`
              );
            }

            // Force again with multiple attempts and delays
            for (let attempt = 0; attempt < 5; attempt++) {
              // Remove any existing background styles first
              el.style.removeProperty("background-color");
              void el.offsetHeight;

              // Apply with !important
              el.style.setProperty("background-color", hoverBgStr, "important");
              el.style.backgroundColor = hoverBgStr;

              // Force multiple reflows
              void el.offsetHeight;
              void el.offsetHeight;

              // Check if applied
              const recheckBg = parseCSSColorToRGBA(
                getComputedStyle(el).backgroundColor,
                [0, 0, 0, 0]
              );
              if (recheckBg[3] > 0.5) {
                const recheckBgRGB = recheckBg.slice(0, 3);
                const recheckDiff =
                  Math.abs(recheckBgRGB[0] - hoverBgParsed[0]) +
                  Math.abs(recheckBgRGB[1] - hoverBgParsed[1]) +
                  Math.abs(recheckBgRGB[2] - hoverBgParsed[2]);
                if (recheckDiff < 5) {
                  console.log(
                    `   ✅ Hover BG applied successfully after ${
                      attempt + 1
                    } attempts`
                  );
                  break;
                }
              }

              // Small delay for browser repaint (using setTimeout instead of await)
              await new Promise((r) => setTimeout(r, 16));
            }

            // Restore transitions after 100ms
            if (originalTransition && originalTransition !== "none") {
              setTimeout(() => {
                el.style.transition = originalTransition;
                console.log(`   ⚙️  Restored transitions`);
              }, 100);
            }

            // Use the hover background we want for contrast calculation
            afterBgRGB = hoverBgParsed.slice(0, 3);
          }
        }
      } else {
        // Invalid hover background - fall back to corrected background
        console.warn(
          `   ⚠️ Invalid hover BG parsed, using corrected BG: ${rgbToStr(
            correctedBgRGB
          )}`
        );
        afterBgRGB = correctedBgRGB;
      }
    } else {
      // Text-only element or invalid hover background - use effective background
      const afterBg = getEffectiveBackgroundRGBA(el);
      afterBgRGB = afterBg ? afterBg.slice(0, 3) : correctedBgRGB;
    }

    // Use the hover colors we calculated (for contrast verification)
    const finalHoverFgRGB = hoverFgRGB || [0, 0, 0];
    const afterContrast = wcagContrast(finalHoverFgRGB, afterBgRGB);
    console.log(
      `   ✅ After hover: FG=${rgbToStr(finalHoverFgRGB)}, BG=${rgbToStr(
        afterBgRGB
      )}, Contrast=${afterContrast.toFixed(2)}:1 (target: ${target.toFixed(
        2
      )}:1)`
    );

    if (afterContrast >= target) {
      console.log(
        `   ✅ Hover contrast PASS (${afterContrast.toFixed(
          2
        )}:1 >= ${target.toFixed(2)}:1)`
      );
    } else {
      console.warn(
        `   ⚠️  Hover contrast FAIL (${afterContrast.toFixed(
          2
        )}:1 < ${target.toFixed(2)}:1)`
      );
      // Force optimal colors if contrast still fails
      const bgLum = relLuminance(afterBgRGB);
      const forcedFg = bgLum > 0.5 ? [0, 0, 0] : [255, 255, 255];
      const forcedFgStr = `rgb(${forcedFg
        .map((v) => Math.round(v))
        .join(",")})`;
      el.style.setProperty("color", forcedFgStr, "important");
      el.style.color = forcedFgStr;
      console.warn(`   🔧 Forced optimal hover color: ${forcedFgStr}`);
    }

    // CRITICAL: Only apply border color if element originally had a border
    // Don't add borders to elements that don't have them
    const hasOriginalBorder =
      el.getAttribute("data-ai-has-border") !== "false" &&
      (el.getAttribute("data-ai-original-border-width") ||
        (getComputedStyle(el).borderWidth &&
          getComputedStyle(el).borderWidth !== "0px"));

    if (hasOriginalBorder) {
      // Element originally had a border - only change the color, not add a new border
      el.style.setProperty("border-color", hoverFgStr, "important");
    }
    // If element doesn't have a border, don't add one
  };

  const hoverOut = (event) => {
    // Prevent duplicate hover-out calls with more robust checking
    const now = Date.now();
    if (el._aiHoverOutProcessing && now - el._aiHoverOutProcessing < 200) {
      console.log(
        `   ⏭️  Skipping duplicate hover-out (last: ${
          now - el._aiHoverOutProcessing
        }ms ago)`
      );
      return;
    }
    el._aiHoverOutProcessing = now;

    const elementInfo = `${el.tagName} "${(el.textContent || "")
      .trim()
      .substring(0, 30)}"`;
    console.log(`🖱️  [HOVER OUT] ${elementInfo}`);

    // CRITICAL: Stop event propagation FIRST to prevent other handlers from interfering
    if (event) {
      event.stopPropagation();
      event.stopImmediatePropagation();
    }

    // Get current state before restoring (still in hover state)
    const hoverBg = getEffectiveBackgroundRGBA(el);
    const hoverFg = parseCSSColorToRGBA(getComputedStyle(el).color, [0, 0, 0]);
    const hoverBgRGB = hoverBg ? hoverBg.slice(0, 3) : correctedBgRGB;
    const hoverFgRGB = hoverFg.slice(0, 3);
    const hoverContrast = wcagContrast(hoverFgRGB, hoverBgRGB);
    console.log(
      `   📊 Current hover state: FG=${rgbToStr(hoverFgRGB)}, BG=${rgbToStr(
        hoverBgRGB
      )}, Contrast=${hoverContrast.toFixed(2)}:1`
    );

    // CRITICAL: Read the stored normal background from data attribute
    // This MUST be the corrected background (stored effective background)
    const storedNormalBg = el.getAttribute("data-ai-normal-bg");
    const storedEffectiveBg = el.getAttribute("data-ai-effective-bg");

    // Determine which background to use for restoration
    // Priority: stored normal BG > stored effective BG > closure variable > current effective
    let bgToRestore = storedNormalBg || storedEffectiveBg || normalBgStr;
    let finalBgRGB;
    let backgroundForContrast;

    if (bgToRestore) {
      // We have a stored background to restore to
      const restoreBgParsed = parseCSSColorToRGBA(bgToRestore, null);
      if (restoreBgParsed) {
        finalBgRGB = restoreBgParsed.slice(0, 3);
        backgroundForContrast = finalBgRGB;
        console.log(`   ✅ Will restore to stored BG: ${bgToRestore}`);

        // CRITICAL: Always apply the stored background as inline style if we have one
        // Check if this element should have a background (stored in attribute or check if stored BG exists)
        const hasStoredBg = storedNormalBg || storedEffectiveBg;
        const tagName = el.tagName.toLowerCase();
        const isButtonLike =
          tagName === "button" ||
          el.getAttribute("role") === "button" ||
          (tagName === "a" &&
            (el.classList.toString().toLowerCase().includes("btn") ||
              el.classList.toString().toLowerCase().includes("button")));

        if (hasStoredBg && (isButtonLike || storedNormalBg)) {
          // Element should have a background - force the background to be restored
          // 1. Remove the property first to clear any hover styles
          el.style.removeProperty("background-color");
          void el.offsetHeight;

          // 2. Apply the stored normal background with !important
          el.style.setProperty("background-color", bgToRestore, "important");
          void el.offsetHeight;
          void el.offsetHeight;

          // 3. Also set it directly on the style object (sometimes more reliable)
          el.style.backgroundColor = bgToRestore;
          void el.offsetHeight;

          // 4. Reapply with !important one more time
          el.style.setProperty("background-color", bgToRestore, "important");
          void el.offsetHeight;
          void el.offsetHeight;

          // 5. Remove any CSS class-based hover states that might be interfering
          const hoverClass = el.getAttribute("data-ai-hover-class");
          if (hoverClass) {
            el.classList.remove(hoverClass);
          }

          console.log(`   🔄 Forced restoration of stored BG: ${bgToRestore}`);
        } else {
          // Text-only element - remove any background that was accidentally applied
          el.style.removeProperty("background-color");
          console.log(
            `   🔄 Removed background-color property (text-only element)`
          );
          // Use effective background for contrast calculation
          const currentEffectiveBg = getEffectiveBackgroundRGBA(el);
          finalBgRGB = currentEffectiveBg
            ? currentEffectiveBg.slice(0, 3)
            : [255, 255, 255];
          backgroundForContrast = finalBgRGB;
        }
      } else {
        // Failed to parse stored BG, use current effective
        const currentEffectiveBg = getEffectiveBackgroundRGBA(el);
        finalBgRGB = currentEffectiveBg
          ? currentEffectiveBg.slice(0, 3)
          : [255, 255, 255];
        backgroundForContrast = finalBgRGB;
        console.warn(
          `   ⚠️  Failed to parse stored BG, using current effective: ${rgbToStr(
            finalBgRGB
          )}`
        );
      }
    } else {
      // No stored background - use current effective background
      const currentEffectiveBg = getEffectiveBackgroundRGBA(el);
      finalBgRGB = currentEffectiveBg
        ? currentEffectiveBg.slice(0, 3)
        : [255, 255, 255];
      backgroundForContrast = finalBgRGB;
      console.log(
        `   ✅ No stored BG, using current effective BG: ${rgbToStr(
          finalBgRGB
        )}`
      );

      // Store it for future use
      el.setAttribute(
        "data-ai-effective-bg",
        `rgb(${finalBgRGB.map((v) => Math.round(v)).join(",")})`
      );
    }

    // Get the stored normal color - this MUST be the corrected color, not original
    const storedNormalFg = el.getAttribute("data-ai-normal-fg");
    let normalFgToUse = verifiedCorrectedFgRGB || correctedFgRGB;

    // ALWAYS use stored attribute if available - it represents the corrected normal state
    if (storedNormalFg) {
      const parsed = parseCSSColorToRGBA(storedNormalFg, null);
      if (parsed) {
        normalFgToUse = parsed.slice(0, 3);
        console.log(
          `   📋 Using stored corrected normal FG: ${storedNormalFg} (${rgbToStr(
            normalFgToUse
          )})`
        );
      } else {
        console.warn(
          `   ⚠️  Failed to parse stored normal FG: ${storedNormalFg}, using verified corrected FG`
        );
      }
    } else {
      console.warn(
        `   ⚠️  No stored normal FG attribute found! Using verified corrected FG: ${rgbToStr(
          normalFgToUse
        )}`
      );
      // Store it for future use
      const fgStr = `rgb(${normalFgToUse.map((v) => Math.round(v)).join(",")})`;
      el.setAttribute("data-ai-normal-fg", fgStr);
      console.log(`   💾 Stored normal FG: ${fgStr}`);
    }

    // CRITICAL: Use the stored normal background (corrected) for contrast calculation
    // This is the background we want to restore to, regardless of what's currently computed
    console.log(
      `   🎯 Using stored normal BG for contrast: ${rgbToStr(
        backgroundForContrast
      )} (this is the corrected background)`
    );

    // Verify the stored color meets contrast with the stored normal background
    let normalFgContrast = wcagContrast(normalFgToUse, backgroundForContrast);
    let restoreFg = normalFgToUse;
    console.log(
      `   🔍 Checking stored normal FG contrast: ${normalFgContrast.toFixed(
        2
      )}:1 (target: ${target.toFixed(2)}:1) against stored normal BG ${rgbToStr(
        backgroundForContrast
      )}`
    );

    // If the stored normal color doesn't meet contrast, recalculate based on stored normal background
    if (normalFgContrast < target) {
      console.warn(
        `   ⚠️  Stored normal FG contrast FAIL (${normalFgContrast.toFixed(
          2
        )}:1 < ${target.toFixed(2)}:1), recalculating...`
      );

      // Recalculate to ensure it meets contrast with the stored normal background
      const oldFg = [...restoreFg];
      restoreFg = adjustColorToContrast(
        normalFgToUse,
        backgroundForContrast,
        target
      );
      const newContrast = wcagContrast(restoreFg, backgroundForContrast);
      console.log(
        `   🔧 Adjusted FG: ${rgbToStr(oldFg)} → ${rgbToStr(
          restoreFg
        )}, Contrast: ${newContrast.toFixed(2)}:1`
      );

      // If still below target, use optimal color (black or white)
      if (newContrast < target) {
        const bgLum = relLuminance(backgroundForContrast);
        const forcedFg = bgLum > 0.5 ? [0, 0, 0] : [255, 255, 255];
        console.warn(
          `   ⚠️  Adjustment still below target, forcing to ${rgbToStr(
            forcedFg
          )}`
        );
        restoreFg = forcedFg;
        normalFgContrast = wcagContrast(restoreFg, backgroundForContrast);
      } else {
        normalFgContrast = newContrast;
      }

      // Update the stored normal color for future hover cycles
      const updatedNormalFgStr = `rgb(${restoreFg
        .map((v) => Math.round(v))
        .join(",")})`;
      el.setAttribute("data-ai-normal-fg", updatedNormalFgStr);
      console.log(`   💾 Updated stored normal FG: ${updatedNormalFgStr}`);
    } else {
      console.log(
        `   ✅ Stored normal FG contrast PASS (${normalFgContrast.toFixed(
          2
        )}:1 >= ${target.toFixed(2)}:1)`
      );
    }

    // Restore text color with the verified high-contrast color
    const finalNormalFgStr = `rgb(${restoreFg
      .map((v) => Math.round(v))
      .join(",")})`;
    el.style.setProperty("color", finalNormalFgStr, "important");
    console.log(`   🎨 Applied normal FG: ${finalNormalFgStr}`);

    // Also ensure the background is set to the stored normal background (force it again)
    if (storedNormalBg && hasBackground) {
      el.style.setProperty("background-color", storedNormalBg, "important");
      console.log(`   🎨 Applied stored normal BG: ${storedNormalBg}`);
      void el.offsetHeight;
      void el.offsetHeight;
    }

    // CRITICAL: Restore original border state (or remove border if element didn't have one)
    const hasOriginalBorder = el.getAttribute("data-ai-has-border") !== "false";
    const originalBorderWidth = el.getAttribute(
      "data-ai-original-border-width"
    );
    const originalBorderStyle = el.getAttribute(
      "data-ai-original-border-style"
    );
    const originalBorderColor = el.getAttribute(
      "data-ai-original-border-color"
    );

    if (
      hasOriginalBorder &&
      originalBorderWidth &&
      originalBorderStyle &&
      originalBorderColor
    ) {
      // Element originally had a border - restore it
      el.style.setProperty("border-width", originalBorderWidth, "important");
      el.style.setProperty("border-style", originalBorderStyle, "important");
      el.style.setProperty("border-color", originalBorderColor, "important");
      console.log(
        `   🔄 Restored original border: ${originalBorderWidth} ${originalBorderStyle} ${originalBorderColor}`
      );
    } else {
      // Element didn't have a border - ensure no border is applied
      el.style.removeProperty("border-width");
      el.style.removeProperty("border-style");
      el.style.removeProperty("border-color");
      console.log(`   🔄 Removed border (element didn't originally have one)`);
    }

    // Final verification: check contrast using stored normal background
    // This ensures we're always checking against the corrected background, not whatever is computed
    const finalContrast = wcagContrast(restoreFg, backgroundForContrast);
    console.log(
      `   ✅ Final verification: FG=${rgbToStr(restoreFg)}, BG=${rgbToStr(
        backgroundForContrast
      )} (stored normal), Contrast=${finalContrast.toFixed(
        2
      )}:1 (target: ${target.toFixed(2)}:1)`
    );

    if (finalContrast < target) {
      // Force correction if still below target
      const bgLum = relLuminance(backgroundForContrast);
      const forcedFg = bgLum > 0.5 ? [0, 0, 0] : [255, 255, 255];
      const forcedFgStr = `rgb(${forcedFg
        .map((v) => Math.round(v))
        .join(",")})`;
      console.error(
        `   ❌ Final contrast FAIL (${finalContrast.toFixed(
          2
        )}:1 < ${target.toFixed(2)}:1), forcing to ${forcedFgStr}`
      );
      el.style.setProperty("color", forcedFgStr, "important");
      el.setAttribute("data-ai-normal-fg", forcedFgStr);

      // Verify the forced correction
      const forcedContrast = wcagContrast(forcedFg, backgroundForContrast);
      console.log(
        `   🔧 Forced correction applied: Contrast=${forcedContrast.toFixed(
          2
        )}:1`
      );
    } else {
      console.log(
        `   ✅ Final contrast PASS (${finalContrast.toFixed(
          2
        )}:1 >= ${target.toFixed(2)}:1)`
      );
    }
  };

  // Log hover state info
  if (hoverBgStr && !hoverBgStr.includes("NaN")) {
    console.log(`   📋 Hover BG: ${hoverBgStr}`);
  } else {
    console.log(
      `   📋 Hover BG: (none - text-only element${
        hoverBgStr && hoverBgStr.includes("NaN") ? " or invalid" : ""
      })`
    );
  }
  console.log(`   📋 Hover FG: ${hoverFgStr}`);
  if (hasBackground && hoverBgStr && !hoverBgStr.includes("NaN")) {
    const validContrast =
      isFinite(finalHoverContrast) && !isNaN(finalHoverContrast)
        ? finalHoverContrast
        : wcagContrast(adjustedHoverFg, adjustedHoverBg);
    console.log(`   📋 Hover contrast: ${validContrast.toFixed(2)}:1`);
  } else {
    const hoverFgContrast = wcagContrast(
      parseCSSColorToRGBA(hoverFgStr, [0, 0, 0]).slice(0, 3),
      correctedBgRGB
    );
    console.log(
      `   📋 Hover contrast: ${hoverFgContrast.toFixed(2)}:1 (text-only)`
    );
  }

  // CRITICAL: Check if handlers are already attached to prevent duplicates
  if (el._aiHoverIn && el._aiHoverOut) {
    // Handlers already exist - check if they're the same functions
    if (el._aiHoverIn === hoverIn && el._aiHoverOut === hoverOut) {
      console.log(
        `   ⏭️  Hover handlers already attached, skipping duplicate attachment`
      );
      return; // Already attached, don't attach again
    }
    // Different handlers - remove old ones first
    el.removeEventListener("mouseenter", el._aiHoverIn, true);
    el.removeEventListener("mouseleave", el._aiHoverOut, true);
    el.removeEventListener("mouseenter", el._aiHoverIn, false);
    el.removeEventListener("mouseleave", el._aiHoverOut, false);
  }

  // Store handlers on element for cleanup
  el._aiHoverIn = hoverIn;
  el._aiHoverOut = hoverOut;

  // Initialize processing flags to prevent duplicate event firing
  el._aiHoverInProcessing = 0;
  el._aiHoverOutProcessing = 0;

  // Add event listeners - use capture phase to ensure we run FIRST and override everything
  el.addEventListener("mouseenter", hoverIn, true);
  el.addEventListener("mouseleave", hoverOut, true);
  console.log(`   ✅ Hover handlers added (JavaScript-based, capture phase)`);

  // Also add CSS rule as fallback with maximum specificity
  try {
    const sheet = getOrCreateButtonHoverSheet();
    const uniqueClass = `ai-btn-hover-${buttonHoverCounter++}`;
    el.classList.add(uniqueClass);
    el.setAttribute("data-ai-hover-class", uniqueClass);

    const tagName = el.tagName.toLowerCase();
    // Only include background-color in CSS if element has a background and hoverBgStr is valid
    const bgRule =
      hasBackground && hoverBgStr && !hoverBgStr.includes("NaN")
        ? `background-color: ${hoverBgStr} !important;`
        : "";

    // CRITICAL: Only include border-color if element originally had a border
    // Don't add borders to elements that don't have them
    const hasOriginalBorder = el.getAttribute("data-ai-has-border") !== "false";
    const borderRule = hasOriginalBorder
      ? `border-color: ${hoverFgStr} !important;`
      : "";

    // Use maximum specificity: tag.class.class:hover:hover
    const hoverRule = `${tagName}.${uniqueClass}.${uniqueClass}:hover:hover { 
      ${bgRule}
      color: ${hoverFgStr} !important;
      ${borderRule}
    }`;

    sheet.insertRule(hoverRule, sheet.cssRules.length);
    console.log(`   ✅ CSS fallback rule also added (max specificity)`);
  } catch (err) {
    // CSS rule is just a fallback, JavaScript handlers are primary
    console.log(
      `   ⚠️ CSS fallback rule failed (JavaScript handlers are active): ${err.message}`
    );
  }
}

// Color adjustment with hue preservation

// Convert RGB to HSL
function rgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h,
    s,
    l = (max + min) / 2;

  if (max === min) {
    h = s = 0;
  } else {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);

    switch (max) {
      case r:
        h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
        break;
      case g:
        h = ((b - r) / d + 2) / 6;
        break;
      case b:
        h = ((r - g) / d + 4) / 6;
        break;
    }
  }

  return [h, s, l];
}

// Convert HSL to RGB
function hslToRgb(h, s, l) {
  let r, g, b;

  if (s === 0) {
    r = g = b = l;
  } else {
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };

    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;

    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }

  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

function adjustColorToContrast(fgRGB, bgRGB, targetRatio) {
  console.log(`   🎯 [adjustColorToContrast] Called with target: ${targetRatio.toFixed(2)}:1, fgRGB: [${fgRGB.join(",")}], bgRGB: [${bgRGB.join(",")}]`);
  const [h, s, l] = rgbToHsl(fgRGB[0], fgRGB[1], fgRGB[2]);
  const bgLuminance = relLuminance(bgRGB);
  const needDarker = bgLuminance > 0.5;
  const originalCr = wcagContrast(fgRGB, bgRGB);
  console.log(`   🎯 [adjustColorToContrast] Original contrast: ${originalCr.toFixed(2)}:1, HSL: [${h.toFixed(2)}, ${s.toFixed(2)}, ${l.toFixed(2)}], needDarker: ${needDarker}`);

  let bestResult = fgRGB;
  let bestCr = originalCr;
  let bestDistanceFromTarget = Math.abs(bestCr - targetRatio);
  console.log(`   🎯 [adjustColorToContrast] Initial best: contrast ${bestCr.toFixed(2)}:1, distance from target: ${bestDistanceFromTarget.toFixed(2)}`);

  // STRATEGY 1: Preserve hue + saturation, adjust lightness MINIMALLY
  // Find the color that meets target but is closest to it (not way over)
  const step = 0.01;
  const searchSteps = needDarker
    ? Array.from({ length: Math.floor(l / step) }, (_, i) => l - i * step)
    : Array.from(
        { length: Math.floor((1 - l) / step) },
        (_, i) => l + i * step
      );

  for (const testL of searchSteps) {
    if (testL < 0 || testL > 1) continue;
    const testRGB = hslToRgb(h, s, testL);
    const cr = wcagContrast(testRGB, bgRGB);
    const distanceFromTarget = Math.abs(cr - targetRatio);

    if (cr >= targetRatio) {
      // Found a color that meets target - check if it's closer than previous best
      if (distanceFromTarget < bestDistanceFromTarget || bestCr < targetRatio) {
        bestResult = testRGB;
        bestCr = cr;
        bestDistanceFromTarget = distanceFromTarget;
        console.log(`   🎯 [adjustColorToContrast] Strategy 1 - Found better: contrast ${cr.toFixed(2)}:1, distance: ${distanceFromTarget.toFixed(2)}, RGB: [${testRGB.map(v => Math.round(v)).join(",")}]`);
        
        // Strict enforcement: only return if contrast >= targetRatio
        if (cr >= targetRatio) {
          console.log(`   ✅ [adjustColorToContrast] Strategy 1 - Strict compliance achieved: ${cr.toFixed(2)}:1 >= ${targetRatio.toFixed(2)}:1`);
          return testRGB;
        }
      }
    } else if (cr > bestCr && bestCr < targetRatio) {
      // Track best result that doesn't meet target yet
      bestResult = testRGB;
      bestCr = cr;
      bestDistanceFromTarget = distanceFromTarget;
    }
  }

  // If we found a result that meets target in Strategy 1, use it (strict enforcement)
  if (bestCr >= targetRatio) {
    console.log(`   ✅ [adjustColorToContrast] Strategy 1 - Strict compliance achieved: ${bestCr.toFixed(2)}:1 >= ${targetRatio.toFixed(2)}:1`);
    return bestResult;
  }
  
  console.log(`   ⚠️  [adjustColorToContrast] Strategy 1 - Best: ${bestCr.toFixed(2)}:1, distance: ${bestDistanceFromTarget.toFixed(2)}, trying Strategy 2...`);

  // STRATEGY 2: Reduce saturation gradually while keeping hue
  // Try to find a color that meets target
  if (bestCr < targetRatio) {
    const targetL = needDarker ? 0.1 : 0.9;
    for (let testS = s; testS >= 0; testS -= 0.05) {
      const testRGB = hslToRgb(h, testS, targetL);
      const cr = wcagContrast(testRGB, bgRGB);
      const distanceFromTarget = Math.abs(cr - targetRatio);

      if (cr >= targetRatio) {
        if (distanceFromTarget < bestDistanceFromTarget || bestCr < targetRatio) {
          bestResult = testRGB;
          bestCr = cr;
          bestDistanceFromTarget = distanceFromTarget;
          console.log(`   🎯 [adjustColorToContrast] Strategy 2 - Found better: contrast ${cr.toFixed(2)}:1, distance: ${distanceFromTarget.toFixed(2)}, RGB: [${testRGB.map(v => Math.round(v)).join(",")}]`);
          
          // Strict enforcement: only return if contrast >= targetRatio
          if (cr >= targetRatio) {
            console.log(`   ✅ [adjustColorToContrast] Strategy 2 - Strict compliance achieved: ${cr.toFixed(2)}:1 >= ${targetRatio.toFixed(2)}:1`);
            return testRGB;
          }
        }
      } else if (cr > bestCr && bestCr < targetRatio) {
        bestResult = testRGB;
        bestCr = cr;
        bestDistanceFromTarget = distanceFromTarget;
      }
    }
  }
  
  if (bestCr >= targetRatio) {
    console.log(`   ✅ [adjustColorToContrast] Strategy 2 - Strict compliance achieved: ${bestCr.toFixed(2)}:1 >= ${targetRatio.toFixed(2)}:1`);
    return bestResult;
  }
  
  console.log(`   ⚠️  [adjustColorToContrast] Strategy 2 - Best: ${bestCr.toFixed(2)}:1, distance: ${bestDistanceFromTarget.toFixed(2)}, trying Strategy 3...`);

  // STRATEGY 3: Try different lightness levels with reduced saturation
  // Fine-tune to meet target
  if (bestCr < targetRatio) {
    for (let testS = s; testS >= 0; testS -= 0.1) {
      const lightRange = needDarker
        ? Array.from({ length: 20 }, (_, i) => Math.max(0, 0.1 - i * 0.05))
        : Array.from({ length: 20 }, (_, i) => Math.min(1, 0.9 + i * 0.05));

      for (const testL of lightRange) {
        if (testL < 0 || testL > 1) continue;
        const testRGB = hslToRgb(h, testS, testL);
        const cr = wcagContrast(testRGB, bgRGB);
        const distanceFromTarget = Math.abs(cr - targetRatio);

        if (cr >= targetRatio) {
          if (distanceFromTarget < bestDistanceFromTarget || bestCr < targetRatio) {
            bestResult = testRGB;
            bestCr = cr;
            bestDistanceFromTarget = distanceFromTarget;
            console.log(`   🎯 [adjustColorToContrast] Strategy 3 - Found better: contrast ${cr.toFixed(2)}:1, distance: ${distanceFromTarget.toFixed(2)}, RGB: [${testRGB.map(v => Math.round(v)).join(",")}]`);
            
            // Strict enforcement: only return if contrast >= targetRatio
            if (cr >= targetRatio) {
              console.log(`   ✅ [adjustColorToContrast] Strategy 3 - Strict compliance achieved: ${cr.toFixed(2)}:1 >= ${targetRatio.toFixed(2)}:1`);
              return testRGB;
            }
          }
        } else if (cr > bestCr && bestCr < targetRatio) {
          bestResult = testRGB;
          bestCr = cr;
          bestDistanceFromTarget = distanceFromTarget;
        }
      }
    }
  }
  
  if (bestCr >= targetRatio) {
    console.log(`   ✅ [adjustColorToContrast] Strategy 3 - Strict compliance achieved: ${bestCr.toFixed(2)}:1 >= ${targetRatio.toFixed(2)}:1`);
    return bestResult;
  }
  
  console.log(`   ⚠️  [adjustColorToContrast] Strategy 3 - Best: ${bestCr.toFixed(2)}:1, distance: ${bestDistanceFromTarget.toFixed(2)}, trying Strategy 4...`);

  // STRATEGY 4: Last resort - try to find a gray that gives close to target contrast
  // Instead of using pure black/white, try to find an intermediate gray
  console.log(`   🎯 [adjustColorToContrast] Strategy 4 - Best so far: ${bestCr.toFixed(2)}:1, target: ${targetRatio.toFixed(2)}:1`);
  if (bestCr < targetRatio) {
    const crBlack = wcagContrast([0, 0, 0], bgRGB);
    const crWhite = wcagContrast([255, 255, 255], bgRGB);
    console.log(`   🎯 [adjustColorToContrast] Strategy 4 - Black contrast: ${crBlack.toFixed(2)}:1, White contrast: ${crWhite.toFixed(2)}:1`);
    
    // If pure black/white exceeds target, try to find a gray closer to target
    if (crBlack >= targetRatio || crWhite >= targetRatio) {
      const useBlack = crBlack > crWhite;
      const maxCr = Math.max(crBlack, crWhite);
      console.log(`   🎯 [adjustColorToContrast] Strategy 4 - Using ${useBlack ? 'black' : 'white'}, max contrast: ${maxCr.toFixed(2)}:1, target: ${targetRatio.toFixed(2)}:1, ratio: ${(maxCr / targetRatio).toFixed(2)}x`);
      
      // If the contrast exceeds target, try to find a gray closer to target
      // This prevents using pure black/white when a gray would be closer to the target
      const exceedsBy = maxCr - targetRatio;
      if (exceedsBy > 0) {
        console.log(`   🎯 [adjustColorToContrast] Strategy 4 - Contrast ${maxCr.toFixed(2)}:1 exceeds target ${targetRatio.toFixed(2)}:1 by ${exceedsBy.toFixed(2)}, searching for gray...`);
        // Binary search for a gray value that gives contrast close to target
        // When using black, we need to find a lighter gray (higher value) that still meets target
        // When using white, we need to find a darker gray (lower value) that still meets target
        // Use binary search to find the gray closest to target
        // Contrast is monotonic: for black on light bg, contrast decreases as gray gets lighter
        // We want to find the lightest gray (for black) or darkest gray (for white) that still gives >= target
        const bgValue = Math.round(bgRGB[0]);
        let grayMin, grayMax;
        
        if (useBlack) {
          grayMin = 0;
          grayMax = Math.min(255, bgValue); // Search up to background value
        } else {
          grayMin = Math.max(0, bgValue); // Search from background value
          grayMax = 255;
        }
        
        let bestGray = useBlack ? 0 : 255;
        let bestGrayCr = maxCr;
        let bestGrayDistance = Math.abs(maxCr - targetRatio);
        
        console.log(`   🔍 [adjustColorToContrast] Strategy 4 - Starting binary search: range [${grayMin}, ${grayMax}], initial best: gray=${bestGray}, contrast=${bestGrayCr.toFixed(2)}:1, distance=${bestGrayDistance.toFixed(2)}`);
        
        // Binary search for the optimal gray
        for (let iter = 0; iter < 20 && grayMax - grayMin > 1; iter++) {
          const testGray = Math.round((grayMin + grayMax) / 2);
          const testRGB = [testGray, testGray, testGray];
          const testCr = wcagContrast(testRGB, bgRGB);
          const testDistance = Math.abs(testCr - targetRatio);
          
          console.log(`   🔍 [adjustColorToContrast] Strategy 4 - Iter ${iter}: gray=${testGray}, contrast=${testCr.toFixed(2)}:1, distance=${testDistance.toFixed(2)}, range=[${grayMin}, ${grayMax}]`);
          
          if (testCr >= targetRatio) {
            // This gray meets target (strict enforcement: only accept colors >= targetRatio)
            if (testDistance < bestGrayDistance || bestGrayCr < targetRatio) {
              bestGray = testGray;
              bestGrayCr = testCr;
              bestGrayDistance = testDistance;
              console.log(`   ✅ [adjustColorToContrast] Strategy 4 - Found gray meeting target: ${testGray}, contrast=${testCr.toFixed(2)}:1 >= ${targetRatio.toFixed(2)}:1, distance=${testDistance.toFixed(2)}`);
            }
            // Continue searching to find the closest gray to target
            // For black: try lighter (higher gray values) to get closer to target
            // For white: try darker (lower gray values) to get closer to target
            if (useBlack) {
              grayMin = testGray + 1; // Search lighter (higher values)
            } else {
              grayMax = testGray - 1; // Search darker (lower values)
            }
          } else {
            // Contrast too low, need darker (for black) or lighter (for white)
            if (useBlack) {
              grayMax = testGray - 1; // Go darker (lower values)
            } else {
              grayMin = testGray + 1; // Go lighter (higher values)
            }
          }
        }
        
        // Also check the endpoints and a few values around bestGray for fine-tuning
        for (let offset = -2; offset <= 2; offset++) {
          const testGray = Math.max(0, Math.min(255, bestGray + offset));
          if (testGray === bestGray) continue;
          const testRGB = [testGray, testGray, testGray];
          const testCr = wcagContrast(testRGB, bgRGB);
          const testDistance = Math.abs(testCr - targetRatio);
          if (testCr >= targetRatio && testDistance < bestGrayDistance) {
            bestGray = testGray;
            bestGrayCr = testCr;
            bestGrayDistance = testDistance;
          }
        }
        
        console.log(`   🔍 [adjustColorToContrast] Strategy 4 - Search complete: best gray=${bestGray}, contrast=${bestGrayCr.toFixed(2)}:1, distance=${bestGrayDistance.toFixed(2)}, pure ${useBlack ? 'black' : 'white'} distance=${Math.abs(maxCr - targetRatio).toFixed(2)}`);
        
        // Use the best gray we found if it meets target (strict enforcement)
        if (bestGrayCr >= targetRatio) {
          console.log(`   ✅ [adjustColorToContrast] Strategy 4 - Strict compliance achieved with gray [${bestGray},${bestGray},${bestGray}]: ${bestGrayCr.toFixed(2)}:1 >= ${targetRatio.toFixed(2)}:1`);
          return [bestGray, bestGray, bestGray];
        }
      }
      
      // Return pure black/white (already verified to meet target)
      const finalResult = useBlack ? [0, 0, 0] : [255, 255, 255];
      const finalCr = useBlack ? crBlack : crWhite;
      console.log(`   ✅ [adjustColorToContrast] Strategy 4 - Strict compliance achieved with pure ${useBlack ? 'black' : 'white'}: ${finalCr.toFixed(2)}:1 >= ${targetRatio.toFixed(2)}:1`);
      return finalResult;
    } else {
      // Black/white don't meet target - this is a critical case
      // IMPORTANT: If black (L=0) and white (L=1) don't meet target, then NO color can meet it
      // This is because black and white have the maximum possible contrast against any background
      console.error(`   🚨 [adjustColorToContrast] Strategy 4 - FAIL: Black/white don't meet Visual Comfort Sensitivity target (black: ${crBlack.toFixed(2)}:1, white: ${crWhite.toFixed(2)}:1, target: ${targetRatio.toFixed(2)}:1)`);
      console.error(`   🔍 [adjustColorToContrast] Strategy 4 - Background RGB: [${bgRGB.map(v => Math.round(v)).join(",")}], Background Luminance: ${relLuminance(bgRGB).toFixed(4)}`);
      console.error(`   🔍 [adjustColorToContrast] Strategy 4 - Max possible contrast: ${Math.max(crBlack, crWhite).toFixed(2)}:1`);
      
      // Check if target is physically impossible
      const maxPossibleContrast = Math.max(crBlack, crWhite);
      if (maxPossibleContrast < targetRatio) {
        const shortBy = targetRatio - maxPossibleContrast;
        console.error(`   🚨 [adjustColorToContrast] Strategy 4 - FAIL: Target ${targetRatio.toFixed(2)}:1 is physically impossible for this background.`);
        console.error(`   🚨 [adjustColorToContrast] Strategy 4 - Background RGB: [${bgRGB.map(v => Math.round(v)).join(",")}], Background Luminance: ${relLuminance(bgRGB).toFixed(4)}`);
        console.error(`   🚨 [adjustColorToContrast] Strategy 4 - Max possible contrast: ${maxPossibleContrast.toFixed(2)}:1 (short by ${shortBy.toFixed(2)}:1)`);
        console.error(`   🚨 [adjustColorToContrast] Strategy 4 - Cannot achieve Visual Comfort Sensitivity target. No correction applied.`);
        // Return original color since we cannot meet target
        return fgRGB;
      }
      
      // If we get here, black/white should meet target but our check says they don't
      // This might be a calculation issue, but let's try exhaustive search anyway
      console.log(`   🔍 [adjustColorToContrast] Strategy 4 - Attempting exhaustive search for color that meets target...`);
      console.log(`   🔍 [adjustColorToContrast] Strategy 4 - NOTE: If black/white don't meet target, exhaustive search will likely fail, but testing anyway...`);
      
      // Try a more aggressive search: test many lightness/saturation combinations
      const bgLum = relLuminance(bgRGB);
      const needDarker = bgLum > 0.5;
      let exhaustiveBest = bestResult;
      let exhaustiveBestCr = bestCr;
      let exhaustiveBestDistance = bestDistanceFromTarget;
      let exhaustiveTests = 0;
      let exhaustiveHits = 0;
      
      // Get original color's hue for hue-preserving search
      const originalHsl = rgbToHsl(fgRGB[0], fgRGB[1], fgRGB[2]);
      const originalH = originalHsl[0];
      
      // PHASE 1: Try original hue and opposite hue with FULL lightness range (0 to 1)
      console.log(`   🔍 [adjustColorToContrast] Strategy 4 - Phase 1: Testing original and opposite hues with FULL lightness range (0 to 1)...`);
      for (let testL = 0; testL <= 1; testL += 0.01) {
        for (let testS = 0; testS <= 1; testS += 0.05) {
          for (const testH of [originalH, (originalH + 0.5) % 1]) {
            exhaustiveTests++;
            const testRGB = hslToRgb(testH, testS, testL);
            const testCr = wcagContrast(testRGB, bgRGB);
            const testDistance = Math.abs(testCr - targetRatio);
            
            if (testCr >= targetRatio) {
              exhaustiveHits++;
              if (testDistance < exhaustiveBestDistance || exhaustiveBestCr < targetRatio) {
                exhaustiveBest = testRGB;
                exhaustiveBestCr = testCr;
                exhaustiveBestDistance = testDistance;
                if (exhaustiveHits <= 10) {
                  console.log(`   ✅ [adjustColorToContrast] Strategy 4 - Phase 1 found color: ${testCr.toFixed(2)}:1 >= ${targetRatio.toFixed(2)}:1 (strict compliance)`);
                }
                // Strict enforcement: return immediately when target is met
                if (testCr >= targetRatio) {
                  console.log(`   ✅ [adjustColorToContrast] Strategy 4 - Phase 1 strict compliance achieved! Tests: ${exhaustiveTests}, Hits: ${exhaustiveHits}`);
                  return testRGB;
                }
              }
            } else if (testCr > exhaustiveBestCr && exhaustiveBestCr < targetRatio) {
              exhaustiveBest = testRGB;
              exhaustiveBestCr = testCr;
              exhaustiveBestDistance = testDistance;
            }
          }
        }
      }
      console.log(`   📊 [adjustColorToContrast] Strategy 4 - Phase 1 complete: Tests=${exhaustiveTests}, Hits=${exhaustiveHits}, Best=${exhaustiveBestCr.toFixed(2)}:1`);
      
      if (exhaustiveBestCr >= targetRatio) {
        console.log(`   ✅ [adjustColorToContrast] Strategy 4 - Phase 1 strict compliance achieved: ${exhaustiveBestCr.toFixed(2)}:1 >= ${targetRatio.toFixed(2)}:1`);
        return exhaustiveBest;
      }
      
      // PHASE 2: Test ALL hues (comprehensive search) with FULL lightness range
      console.log(`   🔍 [adjustColorToContrast] Strategy 4 - Phase 2: Testing ALL hues (0-1) with FULL lightness range (0-1)...`);
      exhaustiveTests = 0;
      exhaustiveHits = 0;
      for (let testH = 0; testH < 1; testH += 0.05) {
        for (let testL = 0; testL <= 1; testL += 0.02) {
          for (let testS = 0; testS <= 1; testS += 0.1) {
            exhaustiveTests++;
            const testRGB = hslToRgb(testH, testS, testL);
            const testCr = wcagContrast(testRGB, bgRGB);
            const testDistance = Math.abs(testCr - targetRatio);
            
            if (testCr >= targetRatio) {
              exhaustiveHits++;
              if (testDistance < exhaustiveBestDistance || exhaustiveBestCr < targetRatio) {
                exhaustiveBest = testRGB;
                exhaustiveBestCr = testCr;
                exhaustiveBestDistance = testDistance;
                if (exhaustiveHits <= 20) {
                  console.log(`   ✅ [adjustColorToContrast] Strategy 4 - Phase 2 found color: ${testCr.toFixed(2)}:1 >= ${targetRatio.toFixed(2)}:1 (strict compliance)`);
                }
                // Strict enforcement: return immediately when target is met
                if (testCr >= targetRatio) {
                  console.log(`   ✅ [adjustColorToContrast] Strategy 4 - Phase 2 strict compliance achieved! Tests: ${exhaustiveTests}, Hits: ${exhaustiveHits}`);
                  return testRGB;
                }
              }
            } else if (testCr > exhaustiveBestCr && exhaustiveBestCr < targetRatio) {
              exhaustiveBest = testRGB;
              exhaustiveBestCr = testCr;
              exhaustiveBestDistance = testDistance;
            }
          }
        }
      }
      console.log(`   📊 [adjustColorToContrast] Strategy 4 - Phase 2 complete: Tests=${exhaustiveTests}, Hits=${exhaustiveHits}, Best=${exhaustiveBestCr.toFixed(2)}:1`);
      
      if (exhaustiveBestCr >= targetRatio) {
        console.log(`   ✅ [adjustColorToContrast] Strategy 4 - Phase 2 strict compliance achieved: ${exhaustiveBestCr.toFixed(2)}:1 >= ${targetRatio.toFixed(2)}:1`);
        return exhaustiveBest;
      }
      
      // PHASE 3: Test ALL RGB values systematically (every 5 steps for performance)
      console.log(`   🔍 [adjustColorToContrast] Strategy 4 - Phase 3: Testing ALL RGB combinations (R/G/B: 0-255 step 5)...`);
      exhaustiveTests = 0;
      exhaustiveHits = 0;
      for (let r = 0; r <= 255; r += 5) {
        for (let g = 0; g <= 255; g += 5) {
          for (let b = 0; b <= 255; b += 5) {
            exhaustiveTests++;
            const testRGB = [r, g, b];
            const testCr = wcagContrast(testRGB, bgRGB);
            const testDistance = Math.abs(testCr - targetRatio);
            
            if (testCr >= targetRatio) {
              exhaustiveHits++;
              if (testDistance < exhaustiveBestDistance || exhaustiveBestCr < targetRatio) {
                exhaustiveBest = testRGB;
                exhaustiveBestCr = testCr;
                exhaustiveBestDistance = testDistance;
                if (exhaustiveHits <= 30) {
                  console.log(`   ✅ [adjustColorToContrast] Strategy 4 - Phase 3 found color: ${testCr.toFixed(2)}:1 >= ${targetRatio.toFixed(2)}:1 (strict compliance, RGB=[${r},${g},${b}])`);
                }
                // Strict enforcement: return immediately when target is met
                if (testCr >= targetRatio) {
                  console.log(`   ✅ [adjustColorToContrast] Strategy 4 - Phase 3 strict compliance achieved! Tests: ${exhaustiveTests}, Hits: ${exhaustiveHits}`);
                  return testRGB;
                }
              }
            } else if (testCr > exhaustiveBestCr && exhaustiveBestCr < targetRatio) {
              exhaustiveBest = testRGB;
              exhaustiveBestCr = testCr;
              exhaustiveBestDistance = testDistance;
            }
          }
        }
      }
      console.log(`   📊 [adjustColorToContrast] Strategy 4 - Phase 3 complete: Tests=${exhaustiveTests}, Hits=${exhaustiveHits}, Best=${exhaustiveBestCr.toFixed(2)}:1`);
      
      if (exhaustiveBestCr >= targetRatio) {
        console.log(`   ✅ [adjustColorToContrast] Strategy 4 - Phase 3 strict compliance achieved: ${exhaustiveBestCr.toFixed(2)}:1 >= ${targetRatio.toFixed(2)}:1`);
        return exhaustiveBest;
      }
      
      // If still can't meet target, this is a failure - do not return sub-target result
      console.error(`   🚨 [adjustColorToContrast] Strategy 4 - FAIL: Cannot meet target ${targetRatio.toFixed(2)}:1 after testing ${exhaustiveTests} colors`);
      console.error(`   🚨 [adjustColorToContrast] Strategy 4 - Best found: ${exhaustiveBestCr.toFixed(2)}:1 (below target by ${(targetRatio - exhaustiveBestCr).toFixed(2)}:1, RGB: [${exhaustiveBest.map(v => Math.round(v)).join(",")}])`);
      console.error(`   🚨 [adjustColorToContrast] Strategy 4 - Cannot achieve Visual Comfort Sensitivity target. No correction applied.`);
      // Return original color since we cannot meet target
      return fgRGB;
    }
  } else {
    console.log(`   ✅ [adjustColorToContrast] Strategy 4 - Best result already meets target, strict compliance: ${bestCr.toFixed(2)}:1 >= ${targetRatio.toFixed(2)}:1`);
  }

  // Strict enforcement: only return if target is met
  if (bestCr >= targetRatio) {
    console.log(`   ✅ [adjustColorToContrast] FINAL RESULT: Strict compliance achieved - contrast ${bestCr.toFixed(2)}:1 >= ${targetRatio.toFixed(2)}:1, RGB: [${bestResult.map(v => Math.round(v)).join(",")}]`);
    return bestResult;
  } else {
    console.error(`   🚨 [adjustColorToContrast] FINAL RESULT: FAIL - contrast ${bestCr.toFixed(2)}:1 < ${targetRatio.toFixed(2)}:1 (below target by ${(targetRatio - bestCr).toFixed(2)}:1)`);
    console.error(`   🚨 [adjustColorToContrast] Cannot achieve Visual Comfort Sensitivity target. No correction applied.`);
    return fgRGB; // Return original color since we cannot meet target
  }
}

// Element filtering for performance

function isElementVisible(el) {
  try {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;

    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    if (parseFloat(style.opacity) < 0.1) return false;

    return true;
  } catch {
    return false;
  }
}

function hasTextContent(el) {
  // Check for direct text nodes first (fast path)
  for (const node of el.childNodes) {
    if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
      return true;
    }
  }
  // Also check if element has any text content (including nested text)
  // This ensures elements like <a><span>text</span></a> are scanned
  const textContent = el.textContent || "";
  return textContent.trim().length > 0;
}

function shouldScanElement(el) {
  const skipTags = [
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "SVG",
    "PATH",
    "CANVAS",
    "VIDEO",
    "AUDIO",
    "IFRAME",
  ];
  if (skipTags.includes(el.tagName)) return false;
  if (!isElementVisible(el)) return false;
  if (!hasTextContent(el)) return false;
  return true;
}

function getRelevantElements(root = document) {
  const elements = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) => {
      return shouldScanElement(node)
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP;
    },
  });

  let node;
  while ((node = walker.nextNode())) {
    elements.push(node);
  }

  return elements;
}

// Shadow DOM support

function getAllElements(root = document) {
  const elements = getRelevantElements(root);
  const allElements = [...elements];
  elements.forEach((el) => {
    if (el.shadowRoot) {
      allElements.push(...getAllElements(el.shadowRoot));
    }
  });
  return allElements;
}

// Context-aware background mapping

// Global section background cache using WeakMap for memory efficiency
let sectionBackgroundCache = new WeakMap();

// Analyze all sections and store their visual properties
function analyzeSections() {
  // Create new WeakMap (can't clear WeakMap, so create new one)
  sectionBackgroundCache = new WeakMap();
  console.log(
    `🗺️  Analyzing section backgrounds for context-aware correction...`
  );

  const sections = document.querySelectorAll(
    "section, header, footer, main, div, nav, article, aside"
  );
  let analyzedCount = 0;

  sections.forEach((sec) => {
    try {
      // CRITICAL: Use getEffectiveBackgroundRGBA to get the ACTUAL visible background
      // This accounts for transparent sections and parent backgrounds
      const effectiveBgRGBA = getEffectiveBackgroundRGBA(sec);
      const effectiveBg = effectiveBgRGBA.slice(0, 3);
      const effectiveAlpha = effectiveBgRGBA[3];
      
      const style = getComputedStyle(sec);
      const directColor = style.backgroundColor;
      const image = style.backgroundImage;
      
      // Get z-index for section ordering
      let zIndex = parseInt(style.zIndex, 10);
      if (isNaN(zIndex) || style.zIndex === 'auto') {
        zIndex = 0; // Default to 0 for auto or invalid z-index
      }

      // Use the effective background color (actual visible color)
      const color = `rgb(${effectiveBg.map(v => Math.round(v)).join(',')})`;
      const alpha = effectiveAlpha;
      
      // Check if the direct background is transparent or matches effective
      const directRgbaMatch = directColor.match(/rgba?\(([^)]+)\)/);
      let directAlpha = 1;
      if (directRgbaMatch) {
        const parts = directRgbaMatch[1].split(",").map((v) => parseFloat(v.trim()));
        if (parts.length >= 4) {
          directAlpha = parts[3];
        }
      }
      
      // Determine if section has transparent background (uses parent's background)
      const isTransparent = directAlpha < 0.1 || directColor === 'transparent' || directColor === 'rgba(0, 0, 0, 0)';

      // Get bounding rect for visual overlap detection
      const rect = sec.getBoundingClientRect();

      sectionBackgroundCache.set(sec, {
        color: color, // Use effective (visible) background color
        alpha: alpha, // Use effective alpha
        isImage: image !== "none" && !image.includes("gradient"),
        isTransparent: isTransparent, // Track if section itself is transparent
        rect: rect,
        element: sec.tagName.toLowerCase(),
        zIndex: zIndex, // Store z-index for sorting
      });

      analyzedCount++;
    } catch (e) {
      // Skip if getComputedStyle fails
      console.warn(`   ⚠️  Failed to analyze section ${sec.tagName}:`, e);
    }
  });

  console.log(
    `   ✅ Analyzed ${analyzedCount} sections/containers with visual context`
  );
  return analyzedCount;
}

// Get all sections sorted by z-index (lowest to highest)
// This ensures we process sections in the correct visual stacking order
function getSectionsSortedByZIndex() {
  const sections = document.querySelectorAll(
    "section, header, footer, main, div, nav, article, aside"
  );
  
  const sectionsWithZIndex = Array.from(sections)
    .map(sec => {
      try {
        const info = sectionBackgroundCache.get(sec);
        if (info) {
          return { section: sec, zIndex: info.zIndex || 0, info: info };
        }
        // If not in cache, get z-index directly
        const style = getComputedStyle(sec);
        let zIndex = parseInt(style.zIndex, 10);
        if (isNaN(zIndex) || style.zIndex === 'auto') {
          zIndex = 0;
        }
        return { section: sec, zIndex: zIndex, info: null };
      } catch (e) {
        return { section: sec, zIndex: 0, info: null };
      }
    })
    .sort((a, b) => {
      // Sort by z-index (lowest first), then by DOM order if z-index is equal
      if (a.zIndex !== b.zIndex) {
        return a.zIndex - b.zIndex;
      }
      // If z-index is equal, maintain DOM order
      const position = a.section.compareDocumentPosition(b.section);
      return position & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
  
  return sectionsWithZIndex.map(item => item.section);
}

// Get all elements within a specific section
function getElementsInSection(section) {
  if (!section) return [];
  
  const allElements = getAllElements(section);
  const sectionElements = [];
  
  allElements.forEach(el => {
    // Check if element is actually within this section
    if (section.contains(el) || section === el) {
      sectionElements.push(el);
    }
  });
  
  return sectionElements;
}

// Get section that visually contains the element (based on bounding rects)
function getSectionForElement(el) {
  if (!el) return null;

  const rect = el.getBoundingClientRect();
  let target = null;
  let bestMatch = null;
  let bestOverlap = 0;

  // Find section with best visual overlap
  // We need to iterate through all sections since WeakMap doesn't support iteration
  // So we'll use a different approach: check closest ancestor first, then check siblings
  const section = el.closest(
    "section, header, footer, main, div, nav, article, aside"
  );

  if (section && sectionBackgroundCache.has(section)) {
    const info = sectionBackgroundCache.get(section);
    const sRect = info.rect;

    // Check if element is visually within section bounds
    if (
      rect.top >= sRect.top &&
      rect.bottom <= sRect.bottom &&
      rect.left >= sRect.left &&
      rect.right <= sRect.right
    ) {
      return section;
    }
  }

  // Fallback: return closest section ancestor
  return section;
}

// Get effective background for an element based on its visual section context
function getEffectiveBackground(el) {
  const sec = getSectionForElement(el);

  if (sec && sectionBackgroundCache.has(sec)) {
    return sectionBackgroundCache.get(sec);
  }

  // Default fallback
  return { color: "rgb(255,255,255)", alpha: 1, isImage: false, rect: null };
}

// Get parent section info (fallback method using DOM hierarchy)
function getParentSectionInfo(el) {
  if (!el) {
    return { color: "rgb(255,255,255)", alpha: 1, isImage: false };
  }

  // Find nearest section ancestor
  const section = el.closest(
    "section, header, footer, main, div, nav, article, aside"
  );

  if (section && sectionBackgroundCache.has(section)) {
    return sectionBackgroundCache.get(section);
  }

  // Fallback: check parent elements
  let parent = el.parentElement;
  let depth = 0;
  while (parent && depth < 5) {
    if (sectionBackgroundCache.has(parent)) {
      return sectionBackgroundCache.get(parent);
    }
    parent = parent.parentElement;
    depth++;
  }

  // Default fallback
  return { color: "rgb(255,255,255)", alpha: 1, isImage: false };
}

// Lazy section scanning on scroll (for dynamically loaded content)
let scrollDebounceTimer = null;
function debounce(func, wait) {
  return function (...args) {
    clearTimeout(scrollDebounceTimer);
    scrollDebounceTimer = setTimeout(() => func.apply(this, args), wait);
  };
}

// Lazy scan sections on scroll (for dynamically loaded content)
const lazyScanSections = debounce(() => {
  let newSections = 0;
  document
    .querySelectorAll("section, header, footer, main, div, nav, article, aside")
    .forEach((sec) => {
      if (!sectionBackgroundCache.has(sec)) {
        try {
          const style = getComputedStyle(sec);
          const color = style.backgroundColor;
          const image = style.backgroundImage;

          const rgbaMatch = color.match(/rgba?\(([^)]+)\)/);
          let alpha = 1;
          if (rgbaMatch) {
            const parts = rgbaMatch[1]
              .split(",")
              .map((v) => parseFloat(v.trim()));
            if (parts.length >= 4) {
              alpha = parts[3];
            }
          }

          const rect = sec.getBoundingClientRect();

          sectionBackgroundCache.set(sec, {
            color: color,
            alpha: alpha,
            isImage: image !== "none" && !image.includes("gradient"),
            rect: rect,
            element: sec.tagName.toLowerCase(),
          });

          newSections++;
        } catch (e) {
          // Skip if getComputedStyle fails
        }
      }
    });

  if (newSections > 0) {
    console.log(
      `   🔄 Lazy scan: Added ${newSections} new sections to background cache`
    );
  }
}, 500);

// Set up scroll listener for lazy scanning
if (typeof window !== "undefined") {
  window.addEventListener("scroll", lazyScanSections, { passive: true });
}

// API communication with retry and fallback

const API_ENDPOINTS = [
  "http://127.0.0.1:5000/predict",
  "http://localhost:5000/predict",
];

let workingEndpoint = API_ENDPOINTS[0];
let apiAvailable = null;

async function checkAPIHealth() {
  console.log(`   🔍 Starting API health check...`);
  for (const endpoint of API_ENDPOINTS) {
    try {
      const healthEndpoint = endpoint.replace("/predict", "/");
      console.log(`   🔍 Checking API health at: ${healthEndpoint}`);

      const response = await fetch(healthEndpoint, {
        method: "GET",
        signal: AbortSignal.timeout(2000),
      });

      if (response.ok) {
        const data = await response.json();
        workingEndpoint = endpoint;
        apiAvailable = true;
        console.log(
          `   ✅ API is healthy - Model: ${
            data.model_type || "unknown"
          }, Features: ${data.model_features || "unknown"}`
        );
        return data; // Return API info instead of just true
      } else {
        console.log(`   ⚠️  API endpoint returned status ${response.status}`);
      }
    } catch (e) {
      console.log(
        `   ⚠️  API endpoint ${endpoint.replace(
          "/predict",
          "/"
        )} not available: ${e.message}`
      );
      continue;
    }
  }
  apiAvailable = false;
  console.log(
    `   ❌ All API endpoints unavailable - AI corrections will use WCAG-only mode`
  );
  return false;
}

// Global tracking for AI model accuracy
let aiAccuracyStats = {
  totalPredictions: 0,
  correctPredictions: 0,
  incorrectPredictions: 0,
  predictions: [],
  errors: [],
  mistakes: []
};

async function callAI(payload, retries = 2) {
  if (apiAvailable === false) {
    throw new Error("API_UNAVAILABLE");
  }

  const requestId = Date.now() + Math.random();
  const startTime = performance.now();

  for (let i = 0; i < retries; i++) {
    try {
      console.log(
        `   📡 [AI MODEL] Request #${i + 1} to ${workingEndpoint} (ID: ${requestId.toFixed(2)}):`,
        JSON.stringify(payload, null, 2)
      );
      console.log(`   📊 [AI MODEL] Input: FG=rgb(${payload.fg.join(",")}), BG=rgb(${payload.bg.join(",")}), Contrast=${payload.contrast_ratio.toFixed(2)}:1, Element=${payload.element_type}, Font=${payload.font_size}px/${payload.font_weight}, Scale=${payload.user_scale}`);

      const response = await fetch(workingEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5000),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = await response.json();
      apiAvailable = true;
      const responseTime = performance.now() - startTime;

      console.log(`   📥 [AI MODEL] Response (ID: ${requestId.toFixed(2)}, Time: ${responseTime.toFixed(2)}ms):`, JSON.stringify(data, null, 2));
      console.log(`   📊 [AI MODEL] Prediction: Comfortable=${data.comfortable}, Comfort Score=${data.comfort_score?.toFixed(3) || 'N/A'}, Expected Contrast=${data.expected_contrast?.toFixed(2) || 'N/A'}:1`);
      
      // Track prediction for accuracy analysis
      aiAccuracyStats.totalPredictions++;
      const prediction = {
        id: requestId,
        input: payload,
        output: data,
        responseTime: responseTime,
        timestamp: new Date().toISOString()
      };
      aiAccuracyStats.predictions.push(prediction);
      
      return data;
    } catch (error) {
      console.warn(`   ⚠️  [AI MODEL] Request #${i + 1} failed (ID: ${requestId.toFixed(2)}):`, error.message);
      aiAccuracyStats.errors.push({
        id: requestId,
        error: error.message,
        payload: payload,
        timestamp: new Date().toISOString()
      });

      if (i === retries - 1) {
        if (error.name === "AbortError" || error.message.includes("fetch")) {
          apiAvailable = false;
          console.error(`   ❌ [AI MODEL] API unavailable after ${retries} attempts`);
        }
        throw error;
      }

      // Try next endpoint
      const currentIndex = API_ENDPOINTS.indexOf(workingEndpoint);
      workingEndpoint =
        API_ENDPOINTS[(currentIndex + 1) % API_ENDPOINTS.length];
      console.log(`   🔄 [AI MODEL] Retrying with endpoint: ${workingEndpoint}`);
    }
  }
}

// Main scan logic

let scanInProgress = false;

// Process a single element for contrast checking and correction
// Returns: { flagged: boolean, corrected: boolean, skipped: boolean, error: boolean }
async function processElementForContrast(
  el,
  target,
  comfortScale,
  autoCorrect,
  apiAvailable,
  scannedElements,
  stats
) {
  if (scannedElements.has(el)) {
    stats.skipped++;
    return { flagged: false, corrected: false, skipped: true, error: false };
  }

  try {
    const bgRGBA = getEffectiveBackgroundRGBA(el);
    const bg = bgRGBA.slice(0, 3); // Extract RGB for contrast calculation
    const fg = getEffectiveForegroundRGB(el, bg);
    const cr = wcagContrast(fg, bg);

    // Define alreadyFixed early so it's available in all code paths
    const alreadyFixed = el.hasAttribute("data-ai-contrast-fixed");
    
    // Define background-related variables early so they're available in all code paths
    // Check if properties were set by getEffectiveBackgroundRGBA, otherwise compute them
    let hasImageBg = false;
    let hasTransparency = false;
    if (el._aiHasImageBackground !== undefined) {
      hasImageBg = el._aiHasImageBackground;
    } else {
      // Fallback: check directly if element has image background
      hasImageBg = hasBackgroundImage(el);
    }
    if (el._aiHasTransparencyChain !== undefined) {
      hasTransparency = el._aiHasTransparencyChain;
    } else {
      // Fallback: check if background has transparency
      hasTransparency = bgRGBA[3] < 1;
    }
    const hasExplicitBg = hasExplicitBackground(el);

    if (isNaN(cr)) {
      console.warn(`⚠️ Invalid contrast ratio for element:`, el);
      scannedElements.add(el);
      stats.errors++;
      return { flagged: false, corrected: false, skipped: false, error: true };
    }

    // Show contrast ratio for ALL elements, not just flagged ones
    const elementText = (el.textContent || "").trim().substring(0, 40);
    const contrastInfo = `Contrast: ${cr.toFixed(2)}:1${
      cr < target
        ? ` (below target: ${target.toFixed(2)}:1)`
        : " (meets target)"
    }`;

    if (cr < target) {
      console.log(
        `📊 Below threshold: ${
          el.tagName
        } "${elementText}..." - FG: rgb(${fg
          .map((v) => Math.round(v))
          .join(",")}) / BG: rgb(${bg
          .map((v) => Math.round(v))
          .join(",")}) = ${cr.toFixed(2)}:1 (need: ${target.toFixed(
          2
        )}:1)`
      );
    }

    // Check if element is interactive/hoverable - fix hover for ALL interactive elements
    const tagName = el.tagName.toLowerCase();
    const isInteractive = isInteractiveElement(el);

    if (cr >= target) {
      // Element meets threshold - still show contrast info
      if (!el.hasAttribute("data-ai-contrast-fixed")) {
        el.title = `✅ ${contrastInfo}`;
      }

      // ALWAYS ensure interactive elements have hover handlers, regardless of whether they were corrected or not
      if (isInteractive && autoCorrect) {
        // Get current colors (might be corrected or original)
        const currentStyles = getComputedStyle(el);
        const currentBg = parseCSSColorToRGBA(
          currentStyles.backgroundColor,
          bg
        );
        const currentFg = parseCSSColorToRGBA(currentStyles.color, fg);

        // Apply hover handlers if not already present
        if (!el._aiHoverIn) {
          fixButtonHoverState(
            el,
            fg,
            bg,
            currentFg.slice(0, 3),
            currentBg.slice(0, 3),
            target
          );
        }
      }

      scannedElements.add(el);
      return { flagged: false, corrected: false, skipped: false, error: false };
    }

    // Element is below target threshold - should be flagged
    let shouldFlag = cr < target;
    let comfortScore = cr / target;
    
    // Debug: Log all elements below threshold
    if (shouldFlag) {
      console.log(
        `🔍 Element below threshold detected: ${el.tagName} - Contrast: ${cr.toFixed(2)}:1 < Target: ${target.toFixed(2)}:1 - Will be flagged`
      );
    }

    // Always flag elements below target, regardless of API availability
    // API is only used for comfort score calculation, not for flagging decision
    let aiPrediction = null;
    let aiPredictionAccuracy = null;
    if (apiAvailable && shouldFlag) {
      try {
        const meta = extractElementContext(el);
        const payload = {
          fg,
          bg,
          contrast_ratio: cr,
          element_type: meta.type,
          font_size: meta.fontSize,
          font_weight: meta.fontWeight,
          user_scale: comfortScale,
        };

        console.log(
          `   🤖 [AI ANALYSIS] Calling Python model for ${el.tagName} "${elementText}..."`
        );
        console.log(
          `   📊 [AI ANALYSIS] Input data: FG=rgb(${fg.join(",")}), BG=rgb(${bg.join(",")}), Contrast=${cr.toFixed(2)}:1, Element=${meta.type}, Font=${meta.fontSize}px/${meta.fontWeight}, Scale=${comfortScale}`
        );
        
        const data = await callAI(payload, 1);
        comfortScore = data.comfort_score;
        const isComfortable = data.comfortable;
        aiPrediction = {
          comfortable: isComfortable,
          comfortScore: comfortScore,
          expectedContrast: data.expected_contrast || null
        };

        console.log(
          `   ✅ [AI ANALYSIS] Python model response: Comfortable=${isComfortable}, Comfort Score=${comfortScore.toFixed(3)}, Expected Contrast=${data.expected_contrast?.toFixed(2) || 'N/A'}:1`
        );

        // Validate AI prediction accuracy
        // WCAG says needs correction when cr < target (should be hard to read)
        // WCAG says OK when cr >= target (should be comfortable)
        // AI says comfortable when isComfortable = true
        // AI says hard to read when isComfortable = false
        const wcagSaysNeedsCorrection = cr < target;
        const aiSaysComfortable = isComfortable;
        
        // Prediction is correct when:
        // - WCAG says needs correction (cr < target) AND AI says hard to read (!isComfortable)
        // - WCAG says OK (cr >= target) AND AI says comfortable (isComfortable)
        // However, since we only call AI for elements below target (shouldFlag), we expect AI to say hard to read
        // But AI might also consider elements comfortable even if below target (model mistake)
        const predictionMatches = (wcagSaysNeedsCorrection && !aiSaysComfortable) || (!wcagSaysNeedsCorrection && aiSaysComfortable);
        
        if (predictionMatches) {
          aiAccuracyStats.correctPredictions++;
          console.log(
            `   ✅ [AI ACCURACY] Prediction CORRECT: WCAG says ${wcagSaysNeedsCorrection ? 'needs correction (cr < target)' : 'OK (cr >= target)'}, AI says ${aiSaysComfortable ? 'comfortable' : 'hard to read'}`
          );
        } else {
          aiAccuracyStats.incorrectPredictions++;
          const mistakeInfo = {
            element: el.tagName,
            elementText: elementText.substring(0, 50),
            wcagAssessment: wcagSaysNeedsCorrection ? 'needs correction' : 'OK',
            aiAssessment: aiSaysComfortable ? 'comfortable' : 'hard to read',
            contrast: cr,
            target: target,
            difference: Math.abs(cr - target),
            fg: `rgb(${fg.map(v => Math.round(v)).join(",")})`,
            bg: `rgb(${bg.map(v => Math.round(v)).join(",")})`,
            comfortScore: comfortScore,
            expectedContrast: data.expected_contrast || null,
            elementType: meta.type,
            fontSize: meta.fontSize,
            fontWeight: meta.fontWeight,
            scale: comfortScale
          };
          if (!aiAccuracyStats.mistakes) {
            aiAccuracyStats.mistakes = [];
          }
          aiAccuracyStats.mistakes.push(mistakeInfo);
          console.warn(
            `   🚨 [AI ACCURACY] Prediction MISMATCH: WCAG says ${wcagSaysNeedsCorrection ? 'needs correction (cr < target)' : 'OK (cr >= target)'}, AI says ${aiSaysComfortable ? 'comfortable' : 'hard to read'} - Contrast: ${cr.toFixed(2)}:1, Target: ${target.toFixed(2)}:1`
          );
          console.warn(
            `   🚨 [AI MISTAKE DETAILS] Element: ${el.tagName} "${elementText.substring(0, 40)}...", FG: rgb(${fg.map(v => Math.round(v)).join(",")}), BG: rgb(${bg.map(v => Math.round(v)).join(",")}), Type: ${meta.type}, Font: ${meta.fontSize}px/${meta.fontWeight}, Scale: ${comfortScale}`
          );
          aiPredictionAccuracy = {
            correct: false,
            wcagAssessment: wcagSaysNeedsCorrection ? 'needs correction' : 'OK',
            aiAssessment: aiSaysComfortable ? 'comfortable' : 'hard to read',
            contrast: cr,
            target: target,
            difference: Math.abs(cr - target)
          };
        }

        if (!isComfortable) {
          console.log(
            `   ⚠️  [AI ANALYSIS] Python model determined: HARD TO READ (comfort score: ${comfortScore.toFixed(3)}, contrast: ${cr.toFixed(2)}:1, target: ${target.toFixed(2)}:1)`
          );
        } else {
          console.log(
            `   ✅ [AI ANALYSIS] Python model determined: COMFORTABLE (comfort score: ${comfortScore.toFixed(3)}, contrast: ${cr.toFixed(2)}:1, target: ${target.toFixed(2)}:1)`
          );
          if (cr < target) {
            console.warn(
              `   🚨 [AI ERROR] Python model says COMFORTABLE but contrast ${cr.toFixed(2)}:1 is BELOW target ${target.toFixed(2)}:1 - This is a MODEL MISTAKE!`
            );
          }
        }
      } catch (apiError) {
        console.warn(
          `   ⚠️  [AI ANALYSIS] Python model call failed, using WCAG fallback: ${apiError.message}`
        );
        comfortScore = cr / target; // Fallback to WCAG-based comfort
        aiPrediction = { error: apiError.message };
      }
    } else if (shouldFlag) {
      console.log(
        `   📊 [WCAG-ONLY] No AI model available, using WCAG-only mode for ${el.tagName} "${elementText}..."`
      );
    }

    if (shouldFlag) {
      stats.flagged++;
      const elementText = (el.textContent || "").trim().substring(0, 40);
      console.log(
        `🚩 Flagged element: ${el.tagName} "${elementText}..." - Contrast: ${cr.toFixed(
          2
        )}:1 (target: ${target.toFixed(2)}:1)`
      );

      if (autoCorrect) {
        // NON-DESTRUCTIVE: Context-aware, non-destructive contrast enhancement
        // CRITICAL: Use the ACTUAL effective background (from getEffectiveBackgroundRGBA) for brightness check
        // This correctly handles nested elements (e.g., spans inside links with dark backgrounds)
        const actualBgColor = `rgb(${bg.map(v => Math.round(v)).join(',')})`;
        const actualBrightness = calculateBrightness(actualBgColor);
        
        // Get section background context for context-aware correction (for logging/debugging)
        const sectionInfo = getEffectiveBackground(el);
        const { color: secColor, alpha, isImage, isTransparent } = sectionInfo;

        // hasImageBg, hasTransparency, and hasExplicitBg are defined earlier in the function
        const finalBgAlpha = bgRGBA[3];

        // Skip correction ONLY if background is solid bright/white AND contrast is already very close to target
        // This is a safety check to avoid unnecessary corrections when contrast is borderline acceptable
        // Only skip if contrast is within 0.3 of target AND background is very bright white
        // CRITICAL: Only skip elements that are very close to meeting target (e.g., 7.7:1 when target is 8.0:1)
        // Elements with significantly lower contrast (e.g., 3.54:1) should ALWAYS be corrected
        const isVeryCloseToTarget = cr >= target - 0.3;
        // Ensure hasImageBg is defined (it should be from earlier in the function)
        const safeHasImageBg = typeof hasImageBg !== 'undefined' ? hasImageBg : (el._aiHasImageBackground !== undefined ? el._aiHasImageBackground : hasBackgroundImage(el));
        const shouldSkipWhiteBg = finalBgAlpha >= 0.95 && actualBrightness > 240 && !safeHasImageBg && isVeryCloseToTarget;
        
        if (shouldSkipWhiteBg) {
          console.log(
            `🛑 Skipping correction: element on solid bright/white background with contrast very close to target (brightness: ${actualBrightness.toFixed(
              0
            )}, contrast: ${cr.toFixed(2)}:1, target: ${target.toFixed(2)}:1, diff: ${(target - cr).toFixed(2)}:1, actual BG: ${actualBgColor})`
          );
          // Mark as skipped but don't apply correction - contrast is close enough to target
          scannedElements.add(el);
          return { flagged: true, corrected: false, skipped: true, error: false };
        }
        
        // Log when we're NOT skipping white background elements (for debugging)
        if (finalBgAlpha >= 0.95 && actualBrightness > 240 && !safeHasImageBg && !isVeryCloseToTarget) {
          console.log(
            `✅ NOT skipping white background element - contrast ${cr.toFixed(2)}:1 is significantly below target ${target.toFixed(2)}:1 (diff: ${(target - cr).toFixed(2)}:1), will correct`
          );
        }
        
        // Continue with correction for all other elements below target
        // Calculate blended contrast using the full RGBA background
        const blendedContrast = cr; // Already calculated with blended background

        // Determine if inline correction should be applied (non-destructive)
        // Apply when: contrast is below target AND element needs correction
        // Changed from < 4.5 to < target to respect user's comfort scale setting
        // Removed transparency/image requirement - all elements below target should be corrected
        // Removed comfort score requirement for WCAG-only mode - if contrast is below target, correct it
        const shouldApplyCorrection =
          !alreadyFixed &&
          blendedContrast < target;

        // Apply correction to elements with transparency/image backgrounds first (special handling)
        // Ensure hasImageBg and hasTransparency are defined (they should be from earlier in the function)
        const elementHasImageBg = typeof hasImageBg !== 'undefined' ? hasImageBg : (el._aiHasImageBackground !== undefined ? el._aiHasImageBackground : hasBackgroundImage(el));
        const elementHasTransparency = typeof hasTransparency !== 'undefined' ? hasTransparency : (el._aiHasTransparencyChain !== undefined ? el._aiHasTransparencyChain : bgRGBA[3] < 1);
        
        if (shouldApplyCorrection && (alpha < 1 || isImage || elementHasImageBg || elementHasTransparency)) {
            const correctionReason = isImage
              ? "image background"
              : alpha < 1
              ? "semi-transparent section background"
              : elementHasImageBg
              ? "image background"
              : "semi-transparent background";
            console.log(
              `✨ [NON-DESTRUCTIVE CORRECTION] Applying inline CSS correction due to ${correctionReason} with blended contrast ${blendedContrast.toFixed(
                2
              )}:1 < ${target.toFixed(2)}:1`
            );

            // Backup original inline styles before making changes
            if (!el.hasAttribute("data-ai-original-inline-color")) {
              const originalInlineColor = el.style.color || "";
              el.setAttribute(
                "data-ai-original-inline-color",
                originalInlineColor
              );
              if (originalInlineColor) {
                console.log(
                  `   💾 Backed up original inline color: ${originalInlineColor}`
                );
              }
            }

            // NON-DESTRUCTIVE: Apply inline CSS correction (no overlay elements)
            console.log(`   🎯 [CORRECTION] Starting correction for ${el.tagName} "${elementText}..."`);
            console.log(`   📊 [CORRECTION] Original: FG=rgb(${fg.map(v => Math.round(v)).join(",")}), BG=rgb(${bg.map(v => Math.round(v)).join(",")}), Contrast=${cr.toFixed(2)}:1, TARGET=${target.toFixed(2)}:1`);
            if (aiPrediction) {
              console.log(`   🤖 [CORRECTION] AI Prediction: Comfortable=${aiPrediction.comfortable}, Comfort Score=${aiPrediction.comfortScore?.toFixed(3) || 'N/A'}, Expected Contrast=${aiPrediction.expectedContrast?.toFixed(2) || 'N/A'}:1`);
              if (aiPredictionAccuracy && !aiPredictionAccuracy.correct) {
                console.warn(`   🚨 [CORRECTION] AI MODEL MISTAKE DETECTED: ${aiPredictionAccuracy.wcagAssessment} vs AI says ${aiPredictionAccuracy.aiAssessment}`);
              }
            }
            
            let correctedFgRGB;
            try {
              correctedFgRGB = adjustColorToContrast(fg, bg, target);
              if (!correctedFgRGB || !Array.isArray(correctedFgRGB) || correctedFgRGB.length < 3) {
                throw new Error("adjustColorToContrast returned invalid result");
              }
              const checkCr = wcagContrast(correctedFgRGB, bg);
              console.log(`   ✅ [CORRECTION] adjustColorToContrast returned: FG=rgb(${correctedFgRGB.map(v => Math.round(v)).join(",")}), Contrast=${checkCr.toFixed(2)}:1, Target=${target.toFixed(2)}:1, Difference=${(checkCr - target).toFixed(2)}`);
              
              // Validate correction meets target (strict enforcement)
              if (checkCr < target) {
                console.error(`   🚨 [CORRECTION] FAIL: Correction below Visual Comfort Sensitivity target: ${checkCr.toFixed(2)}:1 < ${target.toFixed(2)}:1 (SHORT BY ${(target - checkCr).toFixed(2)})`);
                // FAIL: Do not apply correction below target - force black/white instead
                const bgLum = relLuminance(bg);
                correctedFgRGB = bgLum > 0.5 ? [0, 0, 0] : [255, 255, 255];
                const forcedCr = wcagContrast(correctedFgRGB, bg);
                if (forcedCr < target) {
                  console.error(`   🚨 [CORRECTION] FAIL: Even black/white (${forcedCr.toFixed(2)}:1) cannot meet target ${target.toFixed(2)}:1. Correction not applied.`);
                  return { flagged: true, corrected: false, skipped: false, error: false };
                }
                console.log(`   ✅ [CORRECTION] Forced black/white: ${forcedCr.toFixed(2)}:1 >= ${target.toFixed(2)}:1 (strict compliance achieved)`);
              } else {
                console.log(`   ✅ [CORRECTION] Strict compliance achieved: ${checkCr.toFixed(2)}:1 >= ${target.toFixed(2)}:1`);
              }
            } catch (adjustError) {
              console.error("   ❌ [CORRECTION] Failed to adjust color:", adjustError);
              // CRITICAL: Fallback to black/white (strict enforcement)
              const bgLum = relLuminance(bg);
              correctedFgRGB = bgLum > 0.5 ? [0, 0, 0] : [255, 255, 255];
              const fallbackCr = wcagContrast(correctedFgRGB, bg);
              if (fallbackCr < target) {
                console.error(`   🚨 [CORRECTION] FAIL: Fallback black/white (${fallbackCr.toFixed(2)}:1) cannot meet target ${target.toFixed(2)}:1. Correction not applied.`);
                return { flagged: true, corrected: false, skipped: false, error: false };
              }
              console.log(`   ✅ [CORRECTION] Using black/white fallback: ${fallbackCr.toFixed(2)}:1 >= ${target.toFixed(2)}:1 (strict compliance achieved)`);
            }
            
            const correctedFg = `rgb(${correctedFgRGB
              .map((v) => Math.round(Math.max(0, Math.min(255, v))))
              .join(",")})`;

            // CRITICAL: Never add backgrounds - only adjust text color
            const fgCr = wcagContrast(correctedFgRGB, bg);
            console.log(`   📊 [CORRECTION] Final corrected contrast: ${fgCr.toFixed(2)}:1, TARGET: ${target.toFixed(2)}:1, DIFFERENCE: ${(fgCr - target).toFixed(2)}`);
            
            // STRICT ENFORCEMENT: Only apply if contrast >= target
            if (fgCr < target) {
              console.error(`   🚨 [CORRECTION] FAIL: Final contrast ${fgCr.toFixed(2)}:1 < target ${target.toFixed(2)}:1. Correction not applied.`);
              return { flagged: true, corrected: false, skipped: false, error: false };
            }
            
            // Compare with AI prediction if available
            if (aiPrediction && aiPrediction.expectedContrast) {
              const aiExpected = aiPrediction.expectedContrast;
              const actual = fgCr;
              const aiError = Math.abs(actual - aiExpected);
              console.log(`   🤖 [AI COMPARISON] AI Expected: ${aiExpected.toFixed(2)}:1, Actual: ${actual.toFixed(2)}:1, Error: ${aiError.toFixed(2)}`);
              if (aiError > 1.0) {
                console.warn(`   🚨 [AI ERROR] AI prediction error is LARGE: ${aiError.toFixed(2)}:1 difference between expected and actual contrast`);
              }
            }

            // Apply text color correction only (no backgrounds, no structure changes)
            let newContrast;
            try {
              newContrast = applyTextLayerCorrection(
                el,
                correctedFg,
                null // Never pass background
              );
              if (isNaN(newContrast) || newContrast <= 0) {
                newContrast = fgCr; // Use calculated contrast as fallback
              }
            } catch (applyError) {
              console.error("Failed to apply text correction:", applyError);
              newContrast = fgCr; // Use calculated contrast as fallback
            }

            // Final validation: ensure applied contrast meets target
            if (newContrast < target) {
              console.error(`   🚨 [CORRECTION] FAIL: Applied contrast ${newContrast.toFixed(2)}:1 < target ${target.toFixed(2)}:1. Reverting correction.`);
              return { flagged: true, corrected: false, skipped: false, error: false };
            }

            // Store corrected colors for hover-safe refinement
            el.setAttribute("data-corrected-fg", correctedFg);
            // Never store or add backgrounds

            // HOVER-SAFE: Hover event listeners are already set up in applyHoverLogic()
            // They will use these stored corrected colors to maintain readability on hover

            stats.corrected++;
            el.setAttribute("data-ai-contrast-fixed", "true");
            el.setAttribute("data-original-contrast", cr.toFixed(2));
            el.setAttribute(
              "data-new-contrast",
              newContrast.toFixed(2)
            );
            el.setAttribute("data-fix-type", "inline-css");
            el.setAttribute("data-correction-reason", correctionReason);
            el.setAttribute("data-ai-normal-fg", correctedFg);
            el.setAttribute("data-ai-normal-bg", `rgb(${bg.join(",")})`);
            el.title = `✨ AI optimized contrast (inline CSS)\nOriginal: ${cr.toFixed(
              2
            )}:1\nCorrected: ${newContrast.toFixed(
              2
            )}:1\nReason: ${correctionReason}\nComfort score: ${comfortScore.toFixed(
              3
            )}`;
            scannedElements.add(el);
            return { flagged: true, corrected: true, skipped: false, error: false };
          }
          // Note: Elements with transparency/image that didn't get corrected above will fall through to normal correction

        // Apply normal color adjustment for ALL elements below target that haven't been corrected yet
        // This handles:
        // 1. Elements without transparency/image backgrounds
        // 2. Elements with transparency/image that didn't get corrected in the special path above
        // CRITICAL: Check if element was already corrected to avoid double correction
        const wasCorrectedAbove = el.hasAttribute("data-ai-contrast-fixed");
        if (cr < target && autoCorrect && !alreadyFixed && !wasCorrectedAbove) {
          // Apply correction to all elements below target
          // Ensure hasImageBg and hasTransparency are defined (they should be from earlier in the function)
          const elementHasImageBg = typeof hasImageBg !== 'undefined' ? hasImageBg : (el._aiHasImageBackground !== undefined ? el._aiHasImageBackground : hasBackgroundImage(el));
          const elementHasTransparency = typeof hasTransparency !== 'undefined' ? hasTransparency : (el._aiHasTransparencyChain !== undefined ? el._aiHasTransparencyChain : bgRGBA[3] < 1);
          const elementType = elementHasImageBg 
            ? "image background" 
            : elementHasTransparency 
            ? "semi-transparent background" 
            : "solid background";
          console.log(
            `✨ [CORRECTION] Applying correction to element with ${elementType}: ${el.tagName} "${elementText}..."`
          );
          console.log(
            `   📊 [CORRECTION] Original: FG=rgb(${fg.map(v => Math.round(v)).join(",")}), BG=rgb(${bg.map(v => Math.round(v)).join(",")}), Contrast=${cr.toFixed(2)}:1 < Target=${target.toFixed(2)}:1`
          );
          if (aiPrediction) {
            console.log(`   🤖 [CORRECTION] AI Prediction: Comfortable=${aiPrediction.comfortable}, Comfort Score=${aiPrediction.comfortScore?.toFixed(3) || 'N/A'}`);
            if (aiPredictionAccuracy && !aiPredictionAccuracy.correct) {
              console.warn(`   🚨 [CORRECTION] AI MODEL MISTAKE: ${aiPredictionAccuracy.wcagAssessment} vs AI says ${aiPredictionAccuracy.aiAssessment}`);
            }
          }

          // Backup original inline styles before making changes
          if (!el.hasAttribute("data-ai-original-inline-color")) {
            const originalInlineColor = el.style.color || "";
            el.setAttribute(
              "data-ai-original-inline-color",
              originalInlineColor
            );
            if (originalInlineColor) {
              console.log(
                `   💾 Backed up original inline color: ${originalInlineColor}`
              );
            }
          }

          // CRITICAL: Try hue-preserving adjustment FIRST before falling back to pure black/white
          // This preserves the original color's hue while meeting contrast requirements
          console.log(`   🎯 [CORRECTION] Starting hue-preserving adjustment for ${el.tagName} "${elementText}..."`);
          console.log(`   📊 [CORRECTION] Original: FG=rgb(${fg.map(v => Math.round(v)).join(",")}), BG=rgb(${bg.map(v => Math.round(v)).join(",")}), Contrast=${cr.toFixed(2)}:1, TARGET=${target.toFixed(2)}:1`);
          if (aiPrediction) {
            console.log(`   🤖 [CORRECTION] AI Prediction: Comfortable=${aiPrediction.comfortable}, Comfort Score=${aiPrediction.comfortScore?.toFixed(3) || 'N/A'}`);
          }
          
          let correctedFgRGB;
          try {
            correctedFgRGB = adjustColorToContrast(fg, bg, target);
            if (!correctedFgRGB || !Array.isArray(correctedFgRGB) || correctedFgRGB.length < 3) {
              throw new Error("adjustColorToContrast returned invalid result");
            }
            const checkCr = wcagContrast(correctedFgRGB, bg);
            console.log(`   ✅ [CORRECTION] adjustColorToContrast returned: FG=rgb(${correctedFgRGB.map(v => Math.round(v)).join(",")}), Contrast=${checkCr.toFixed(2)}:1, Target=${target.toFixed(2)}:1`);
          } catch (adjustError) {
            console.error("   ❌ [CORRECTION] Failed to adjust color:", adjustError);
            // Fallback: preserve hue but adjust lightness more aggressively
            const hsl = rgbToHsl(fg[0], fg[1], fg[2]);
            const [h, s, l] = hsl;
            const bgLum = relLuminance(bg);
            const needDarker = bgLum > 0.5;
            const adjustedL = needDarker ? Math.max(0, l - 0.4) : Math.min(1, l + 0.4);
            correctedFgRGB = hslToRgb(h, s, adjustedL);
            const fallbackCr = wcagContrast(correctedFgRGB, bg);
            console.log(`   ⚠️  [CORRECTION] Using fallback adjustment: FG=rgb(${correctedFgRGB.map(v => Math.round(v)).join(",")}), Contrast=${fallbackCr.toFixed(2)}:1`);
          }
          
          const correctedFg = `rgb(${correctedFgRGB
            .map((v) => Math.round(Math.max(0, Math.min(255, v))))
            .join(",")})`;
          const fgCr = wcagContrast(correctedFgRGB, bg);
          
          // If hue-preserving adjustment meets target, use it
          console.log(`   🎯 [CORRECTION] Checking if corrected contrast ${fgCr.toFixed(2)}:1 >= target ${target.toFixed(2)}:1`);
          if (fgCr >= target) {
            el.style.setProperty("color", correctedFg, "important");
            console.log(`   ✅ [CORRECTION] Strict compliance achieved: ${fgCr.toFixed(2)}:1 >= ${target.toFixed(2)}:1`);
            
            // Compare with AI prediction if available
            if (aiPrediction && aiPrediction.expectedContrast) {
              const aiExpected = aiPrediction.expectedContrast;
              const aiError = Math.abs(fgCr - aiExpected);
              console.log(`   🤖 [AI COMPARISON] AI Expected: ${aiExpected.toFixed(2)}:1, Actual: ${fgCr.toFixed(2)}:1, Error: ${aiError.toFixed(2)}`);
              if (aiError > 1.0) {
                console.warn(`   🚨 [AI ERROR] AI prediction error is LARGE: ${aiError.toFixed(2)}:1 difference`);
              }
            }
            
            stats.corrected++;
            el.setAttribute("data-ai-contrast-fixed", "true");
            el.setAttribute("data-original-contrast", cr.toFixed(2));
            el.setAttribute("data-new-contrast", fgCr.toFixed(2));
            el.setAttribute("data-fix-type", "text-color-only");
            el.setAttribute("data-ai-normal-fg", correctedFg);
            el.setAttribute("data-ai-normal-bg", `rgb(${bg.join(",")})`);
            el.title = `✨ AI optimized contrast\nOriginal: ${cr.toFixed(2)}:1\nCorrected: ${fgCr.toFixed(2)}:1 (hue preserved)\nComfort score: ${comfortScore.toFixed(3)}`;
            scannedElements.add(el);
            return { flagged: true, corrected: true, skipped: false, error: false };
          }
          
          // If hue-preserving didn't meet target, try more aggressive hue-preserving adjustment
          console.error(
            `   🚨 [AGGRESSIVE] FAIL: Initial hue-preserving adjustment below target (${fgCr.toFixed(2)}:1 < ${target.toFixed(2)}:1), trying more aggressive adjustment...`
          );
          console.log(`   🔧 [AGGRESSIVE] Entering aggressive adjustment block for ${el.tagName} "${elementText}..."`);
          
          try {
            console.log(`   🔧 [AGGRESSIVE] Inside try block, calling rgbToHsl...`);
            const originalHsl = rgbToHsl(fg[0], fg[1], fg[2]);
            console.log(`   🔧 [AGGRESSIVE] Got HSL:`, originalHsl);
            const [originalH, originalS, originalL] = originalHsl;
            console.log(`   🔧 [AGGRESSIVE] Calling relLuminance...`);
            const bgLum = relLuminance(bg);
            console.log(`   🔧 [AGGRESSIVE] Got bgLum:`, bgLum);
            const needDarker = bgLum > 0.5;
            
            // Try extreme lightness values while preserving hue and reducing saturation if needed
            // IMPORTANT: Find color that meets target but is closest to it (not way over)
            let bestHuePreserved = null;
            let bestHuePreservedCr = fgCr;
            let bestDistanceFromTarget = Math.abs(fgCr - target);
            
            console.log(
              `   🔍 [AGGRESSIVE] Starting search - H=${originalH.toFixed(2)}, S=${originalS.toFixed(2)}, L=${originalL.toFixed(2)}, bgLum=${bgLum.toFixed(3)}, needDarker=${needDarker}, fg=[${fg.join(",")}], bg=[${bg.join(",")}], target=${target.toFixed(2)}:1`
            );
            
            // For medium backgrounds, try both directions to maximize contrast
            const isMediumBg = bgLum >= 0.3 && bgLum <= 0.7;
            
            // Try different saturation levels (from original to 0)
            // Start with higher saturation to preserve color better
            for (let testS = originalS; testS >= 0; testS -= 0.1) {
              // Try multiple lightness levels for each saturation
              // IMPORTANT: Search from values closer to target first, then extremes
              // This helps us find colors closer to target instead of going way over
              let lightnessRange;
              
              // Calculate what lightness might give us close to target contrast
              // Start searching from moderate values, not extremes
              if (isMediumBg) {
                // For medium backgrounds, try moderate values first, then extremes
                if (needDarker) {
                  // Start with darker but not extreme (0.2-0.4), then try extremes if needed
                  lightnessRange = [0.3, 0.25, 0.35, 0.2, 0.4, 0.15, 0.45, 0.1, 0.5, 0.05];
                } else {
                  // Start with lighter but not extreme (0.6-0.8), then try extremes if needed
                  lightnessRange = [0.7, 0.75, 0.65, 0.8, 0.6, 0.85, 0.55, 0.9, 0.5, 0.95];
                }
              } else {
                // For light/dark backgrounds, try values closer to what's needed
                if (needDarker) {
                  // Start with moderate dark values, not extremes
                  lightnessRange = [0.2, 0.25, 0.15, 0.3, 0.1, 0.35, 0.05, 0.4];
                } else {
                  // Start with moderate light values, not extremes
                  lightnessRange = [0.8, 0.75, 0.85, 0.7, 0.9, 0.65, 0.95, 0.6];
                }
              }
              
              for (const testL of lightnessRange) {
                const testRGB = hslToRgb(originalH, testS, testL);
                const testCr = wcagContrast(testRGB, bg);
                const testDistance = Math.abs(testCr - target);
                
                if (testCr >= target) {
                  // Found a color that meets target - check if it's closer than previous best
                  if (testDistance < bestDistanceFromTarget || bestHuePreservedCr < target) {
                    bestHuePreserved = testRGB;
                    bestHuePreservedCr = testCr;
                    bestDistanceFromTarget = testDistance;
                    
                    // Strict enforcement: use immediately when target is met
                    if (testCr >= target) {
                      console.log(
                        `   ✅ [AGGRESSIVE] Strict compliance achieved with hue-preserving solution: rgb(${testRGB.map(v => Math.round(v)).join(",")}) = ${testCr.toFixed(2)}:1 >= ${target.toFixed(2)}:1`
                      );
                      break; // Found solution that meets target
                    }
                  }
                } else if (testCr > bestHuePreservedCr && bestHuePreservedCr < target) {
                  // Track best result that doesn't meet target yet
                  bestHuePreserved = testRGB;
                  bestHuePreservedCr = testCr;
                  bestDistanceFromTarget = testDistance;
                }
              }
              
              // If we found a solution that meets target, stop searching
              if (bestHuePreservedCr >= target) {
                break;
              }
            }
            
            // Log the result
            if (bestHuePreservedCr >= target) {
              console.log(
                `   ✅ [AGGRESSIVE] Found hue-preserving solution: rgb(${bestHuePreserved.map(v => Math.round(v)).join(",")}) = ${bestHuePreservedCr.toFixed(2)}:1 (target: ${target.toFixed(2)}:1, distance: ${bestDistanceFromTarget.toFixed(2)})`
              );
            }
          
            if (bestHuePreservedCr < target) {
              console.error(
                `   🚨 [AGGRESSIVE] FAIL: Best hue-preserving contrast ${bestHuePreservedCr.toFixed(2)}:1 < Visual Comfort Sensitivity target ${target.toFixed(2)}:1 - will try black/white fallback`
              );
            } else {
              console.log(
                `   ✅ [AGGRESSIVE] Found solution with contrast: ${bestHuePreservedCr.toFixed(2)}:1`
              );
            }
            
            // If we found a hue-preserving solution, use it
            if (bestHuePreserved && bestHuePreservedCr >= target) {
              const huePreservedStr = `rgb(${bestHuePreserved.map((v) => Math.round(Math.max(0, Math.min(255, v)))).join(",")})`;
              el.style.setProperty("color", huePreservedStr, "important");
              console.log(
                `   ✅ [AGGRESSIVE] Strict compliance achieved (hue preserved): ${bestHuePreservedCr.toFixed(2)}:1 >= ${target.toFixed(2)}:1`
              );

              stats.corrected++;
              el.setAttribute("data-ai-contrast-fixed", "true");
              el.setAttribute("data-original-contrast", cr.toFixed(2));
              el.setAttribute("data-new-contrast", bestHuePreservedCr.toFixed(2));
              el.setAttribute("data-fix-type", "text-color-only");
              el.setAttribute("data-ai-normal-fg", huePreservedStr);
              el.setAttribute("data-ai-normal-bg", `rgb(${bg.join(",")})`);
              el.title = `✨ AI optimized contrast\nOriginal: ${cr.toFixed(2)}:1\nCorrected: ${bestHuePreservedCr.toFixed(2)}:1 (hue preserved)\nComfort score: ${comfortScore.toFixed(3)}`;
              scannedElements.add(el);
              return { flagged: true, corrected: true, skipped: false, error: false };
            }
          
            // LAST RESORT: Only use pure black/white if hue-preserving methods truly can't meet target
            // But try to find a gray closer to target if black/white exceeds it significantly
            console.log(`   🔄 [AGGRESSIVE] Trying black/white fallback...`);
            const crBlack = wcagContrast([0, 0, 0], bg);
            const crWhite = wcagContrast([255, 255, 255], bg);
            const useBlack = crBlack > crWhite;
            const optimalFg = useBlack ? [0, 0, 0] : [255, 255, 255];
            const optimalContrast = useBlack ? crBlack : crWhite;
            console.log(`   📊 [AGGRESSIVE] Black/white contrast: ${optimalContrast.toFixed(2)}:1 (target: ${target.toFixed(2)}:1)`);
            
            // Declare finalFg and finalContrast in the outer scope
            let finalFg = optimalFg;
            let finalContrast = optimalContrast;
            
            if (optimalContrast >= target) {
              // Black/white meets target - use it (or find gray closer to target)
              // If black/white exceeds target, try to find a gray closer to target
              const exceedsBy = optimalContrast - target;
              
              if (exceedsBy > 0) {
                console.log(`   🎯 [AGGRESSIVE] Contrast ${optimalContrast.toFixed(2)}:1 exceeds target ${target.toFixed(2)}:1 by ${exceedsBy.toFixed(2)}, searching for gray closer to target...`);
                // Try to find a gray that gives contrast closer to target
                let grayMin = useBlack ? 0 : 128;
                let grayMax = useBlack ? 128 : 255;
                let bestGray = optimalFg[0];
                let bestGrayCr = optimalContrast;
                let bestGrayDistance = Math.abs(optimalContrast - target);
                
                // Binary search for a gray value that gives contrast close to target
                for (let i = 0; i < 20; i++) {
                  const testGray = Math.round((grayMin + grayMax) / 2);
                  const testRGB = [testGray, testGray, testGray];
                  const testCr = wcagContrast(testRGB, bg);
                  const testDistance = Math.abs(testCr - target);
                  
                  if (testCr >= target) {
                    if (testDistance < bestGrayDistance) {
                      bestGray = testGray;
                      bestGrayCr = testCr;
                      bestGrayDistance = testDistance;
                    }
                    // Strict enforcement: use gray if it meets target
                    if (testCr >= target) {
                      finalFg = testRGB;
                      finalContrast = testCr;
                      console.log(`   ✅ [AGGRESSIVE] Strict compliance achieved with gray: ${testGray}, contrast=${testCr.toFixed(2)}:1 >= ${target.toFixed(2)}:1`);
                      break;
                    }
                    // Adjust search range
                    if (useBlack) {
                      grayMax = testGray;
                    } else {
                      grayMin = testGray;
                    }
                  } else {
                    // Contrast too low, adjust search range
                    if (useBlack) {
                      grayMin = testGray;
                    } else {
                      grayMax = testGray;
                    }
                  }
                  
                  // Stop if range is too small
                  if (grayMax - grayMin < 2) break;
                }
                
                // Use the best gray we found if it's closer to target than pure black/white
                const blackWhiteDistance = Math.abs(optimalContrast - target);
                if (bestGrayDistance < blackWhiteDistance && bestGrayCr >= target) {
                  finalFg = [bestGray, bestGray, bestGray];
                  finalContrast = bestGrayCr;
                  console.log(`   🎯 [AGGRESSIVE] Using gray (${bestGray}) instead of pure black/white for closer-to-target contrast: ${finalContrast.toFixed(2)}:1 (target: ${target.toFixed(2)}:1, distance: ${bestGrayDistance.toFixed(2)})`);
                } else {
                  console.log(`   ⚠️  [AGGRESSIVE] Gray not better (distance: ${bestGrayDistance.toFixed(2)} vs ${blackWhiteDistance.toFixed(2)}), will use pure ${useBlack ? 'black' : 'white'}`);
                }
              }
            } else {
              // Black/white doesn't meet target - this is critical, try exhaustive search
              console.error(`   🚨 [AGGRESSIVE] FAIL: Black/white don't meet Visual Comfort Sensitivity target (black: ${crBlack.toFixed(2)}:1, white: ${crWhite.toFixed(2)}:1, target: ${target.toFixed(2)}:1)`);
              console.error(`   🔍 [AGGRESSIVE] Background RGB: [${bg.map(v => Math.round(v)).join(",")}], Background Luminance: ${relLuminance(bg).toFixed(4)}`);
              console.error(`   🔍 [AGGRESSIVE] Max possible contrast: ${Math.max(crBlack, crWhite).toFixed(2)}:1`);
              
              // Check if target is physically impossible
              const maxPossibleContrast = Math.max(crBlack, crWhite);
              if (maxPossibleContrast < target) {
                const shortBy = target - maxPossibleContrast;
                console.error(`   🚨 [AGGRESSIVE] FAIL: Target ${target.toFixed(2)}:1 is physically impossible for this background.`);
                console.error(`   🚨 [AGGRESSIVE] Background RGB: [${bg.map(v => Math.round(v)).join(",")}], Background Luminance: ${relLuminance(bg).toFixed(4)}`);
                console.error(`   🚨 [AGGRESSIVE] Max possible contrast: ${maxPossibleContrast.toFixed(2)}:1 (short by ${shortBy.toFixed(2)}:1)`);
                console.error(`   🚨 [AGGRESSIVE] Cannot achieve Visual Comfort Sensitivity target. No correction applied.`);
                // Do not apply correction - return original color
                finalFg = fg;
                finalContrast = cr;
              } else {
                // Try exhaustive search for any color that meets target
                console.log(`   🔍 [AGGRESSIVE] Attempting 3-phase exhaustive search for color that meets target...`);
                console.log(`   🔍 [AGGRESSIVE] NOTE: If black/white don't meet target, exhaustive search will likely fail, but testing anyway...`);
                
                const bgLum = relLuminance(bg);
                const needDarker = bgLum > 0.5;
                let exhaustiveBest = optimalFg;
                let exhaustiveBestCr = optimalContrast;
                let exhaustiveBestDistance = Math.abs(optimalContrast - target);
                let exhaustiveTests = 0;
                let exhaustiveHits = 0;
                
                // Get original color's hue
                const originalHsl = rgbToHsl(fg[0], fg[1], fg[2]);
                const originalH = originalHsl[0];
                
                // PHASE 1: Try original hue and opposite hue with FULL lightness range (0 to 1)
                console.log(`   🔍 [AGGRESSIVE] Phase 1: Testing original and opposite hues with FULL lightness range (0 to 1)...`);
                for (let testL = 0; testL <= 1; testL += 0.01) {
                  for (let testS = 0; testS <= 1; testS += 0.05) {
                    for (const testH of [originalH, (originalH + 0.5) % 1]) {
                      exhaustiveTests++;
                      const testRGB = hslToRgb(testH, testS, testL);
                      const testCr = wcagContrast(testRGB, bg);
                      const testDistance = Math.abs(testCr - target);
                      
                      if (testCr >= target) {
                        exhaustiveHits++;
                        if (testDistance < exhaustiveBestDistance || exhaustiveBestCr < target) {
                          exhaustiveBest = testRGB;
                          exhaustiveBestCr = testCr;
                          exhaustiveBestDistance = testDistance;
                          if (exhaustiveHits <= 10) {
                            console.log(`   ✅ [AGGRESSIVE] Phase 1 found color: ${testCr.toFixed(2)}:1 >= ${target.toFixed(2)}:1 (strict compliance)`);
                          }
                          // Strict enforcement: return immediately when target is met
                          if (testCr >= target) {
                            console.log(`   ✅ [AGGRESSIVE] Phase 1 strict compliance achieved! Tests: ${exhaustiveTests}, Hits: ${exhaustiveHits}`);
                            finalFg = testRGB;
                            finalContrast = testCr;
                            break;
                          }
                        }
                      } else if (testCr > exhaustiveBestCr && exhaustiveBestCr < target) {
                        exhaustiveBest = testRGB;
                        exhaustiveBestCr = testCr;
                        exhaustiveBestDistance = testDistance;
                      }
                    }
                    if (finalContrast >= target) break;
                  }
                  if (finalContrast >= target) break;
                }
                console.log(`   📊 [AGGRESSIVE] Phase 1 complete: Tests=${exhaustiveTests}, Hits=${exhaustiveHits}, Best=${exhaustiveBestCr.toFixed(2)}:1`);
                
                if (exhaustiveBestCr >= target && finalContrast < target) {
                  finalFg = exhaustiveBest;
                  finalContrast = exhaustiveBestCr;
                  console.log(`   ✅ [AGGRESSIVE] Phase 1 strict compliance achieved: ${finalContrast.toFixed(2)}:1 >= ${target.toFixed(2)}:1`);
                } else if (finalContrast < target) {
                  // PHASE 2: Test ALL hues (comprehensive search) with FULL lightness range
                  console.log(`   🔍 [AGGRESSIVE] Phase 2: Testing ALL hues (0-1) with FULL lightness range (0-1)...`);
                  exhaustiveTests = 0;
                  exhaustiveHits = 0;
                  for (let testH = 0; testH < 1; testH += 0.05) {
                    for (let testL = 0; testL <= 1; testL += 0.02) {
                      for (let testS = 0; testS <= 1; testS += 0.1) {
                        exhaustiveTests++;
                        const testRGB = hslToRgb(testH, testS, testL);
                        const testCr = wcagContrast(testRGB, bg);
                        const testDistance = Math.abs(testCr - target);
                        
                        if (testCr >= target) {
                          exhaustiveHits++;
                          if (testDistance < exhaustiveBestDistance || exhaustiveBestCr < target) {
                            exhaustiveBest = testRGB;
                            exhaustiveBestCr = testCr;
                            exhaustiveBestDistance = testDistance;
                            if (exhaustiveHits <= 20) {
                              console.log(`   ✅ [AGGRESSIVE] Phase 2 found color: ${testCr.toFixed(2)}:1 >= ${target.toFixed(2)}:1 (strict compliance)`);
                            }
                            // Strict enforcement: return immediately when target is met
                            if (testCr >= target) {
                              console.log(`   ✅ [AGGRESSIVE] Phase 2 strict compliance achieved! Tests: ${exhaustiveTests}, Hits: ${exhaustiveHits}`);
                              finalFg = testRGB;
                              finalContrast = testCr;
                              break;
                            }
                          }
                        } else if (testCr > exhaustiveBestCr && exhaustiveBestCr < target) {
                          exhaustiveBest = testRGB;
                          exhaustiveBestCr = testCr;
                          exhaustiveBestDistance = testDistance;
                        }
                      }
                      if (finalContrast >= target) break;
                    }
                    if (finalContrast >= target) break;
                  }
                  console.log(`   📊 [AGGRESSIVE] Phase 2 complete: Tests=${exhaustiveTests}, Hits=${exhaustiveHits}, Best=${exhaustiveBestCr.toFixed(2)}:1`);
                  
                  if (exhaustiveBestCr >= target && finalContrast < target) {
                    finalFg = exhaustiveBest;
                    finalContrast = exhaustiveBestCr;
                    console.log(`   ✅ [AGGRESSIVE] Phase 2 strict compliance achieved: ${finalContrast.toFixed(2)}:1 >= ${target.toFixed(2)}:1`);
                  } else if (finalContrast < target) {
                    // PHASE 3: Test ALL RGB values systematically (every 5 steps for performance)
                    console.log(`   🔍 [AGGRESSIVE] Phase 3: Testing ALL RGB combinations (R/G/B: 0-255 step 5)...`);
                    exhaustiveTests = 0;
                    exhaustiveHits = 0;
                    for (let r = 0; r <= 255; r += 5) {
                      for (let g = 0; g <= 255; g += 5) {
                        for (let b = 0; b <= 255; b += 5) {
                          exhaustiveTests++;
                          const testRGB = [r, g, b];
                          const testCr = wcagContrast(testRGB, bg);
                          const testDistance = Math.abs(testCr - target);
                          
                          if (testCr >= target) {
                            exhaustiveHits++;
                            if (testDistance < exhaustiveBestDistance || exhaustiveBestCr < target) {
                              exhaustiveBest = testRGB;
                              exhaustiveBestCr = testCr;
                              exhaustiveBestDistance = testDistance;
                              if (exhaustiveHits <= 30) {
                                console.log(`   ✅ [AGGRESSIVE] Phase 3 found color: ${testCr.toFixed(2)}:1 >= ${target.toFixed(2)}:1 (strict compliance, RGB=[${r},${g},${b}])`);
                              }
                              // Strict enforcement: return immediately when target is met
                              if (testCr >= target) {
                                console.log(`   ✅ [AGGRESSIVE] Phase 3 strict compliance achieved! Tests: ${exhaustiveTests}, Hits: ${exhaustiveHits}`);
                                finalFg = testRGB;
                                finalContrast = testCr;
                                break;
                              }
                            }
                          } else if (testCr > exhaustiveBestCr && exhaustiveBestCr < target) {
                            exhaustiveBest = testRGB;
                            exhaustiveBestCr = testCr;
                            exhaustiveBestDistance = testDistance;
                          }
                        }
                        if (finalContrast >= target) break;
                      }
                      if (finalContrast >= target) break;
                    }
                    console.log(`   📊 [AGGRESSIVE] Phase 3 complete: Tests=${exhaustiveTests}, Hits=${exhaustiveHits}, Best=${exhaustiveBestCr.toFixed(2)}:1`);
                    
                    if (exhaustiveBestCr >= target) {
                      finalFg = exhaustiveBest;
                      finalContrast = exhaustiveBestCr;
                      console.log(`   ✅ [AGGRESSIVE] Phase 3 found color that meets target: ${finalContrast.toFixed(2)}:1`);
                    } else {
                      console.error(`   🚨 [AGGRESSIVE] EXHAUSTIVE SEARCH FAILED: Cannot meet target ${target.toFixed(2)}:1 after testing ${exhaustiveTests} colors`);
                      console.error(`   🚨 [AGGRESSIVE] Best found: ${exhaustiveBestCr.toFixed(2)}:1 (distance: ${exhaustiveBestDistance.toFixed(2)}, RGB: [${exhaustiveBest.map(v => Math.round(v)).join(",")}])`);
                      console.error(`   🚨 [AGGRESSIVE] This suggests the target might be physically impossible, or there's a bug in the search algorithm`);
                      finalFg = exhaustiveBest;
                      finalContrast = exhaustiveBestCr;
                    }
                  }
                }
              }
            }
            
            // STRICT ENFORCEMENT: Only apply if contrast >= target
            if (finalContrast < target) {
              console.error(
                `   🚨 [AGGRESSIVE] FAIL: Correction below Visual Comfort Sensitivity target: ${finalContrast.toFixed(2)}:1 < ${target.toFixed(2)}:1 (SHORT BY ${(target - finalContrast).toFixed(2)})`
              );
              // Force black/white as last resort
              const bgLum = relLuminance(bg);
              const forcedFg = bgLum > 0.5 ? [0, 0, 0] : [255, 255, 255];
              const forcedContrast = wcagContrast(forcedFg, bg);
              if (forcedContrast < target) {
                console.error(`   🚨 [AGGRESSIVE] FAIL: Even black/white (${forcedContrast.toFixed(2)}:1) cannot meet target ${target.toFixed(2)}:1. Correction not applied.`);
                return { flagged: true, corrected: false, skipped: false, error: false };
              }
              // Use forced black/white
              finalFg = forcedFg;
              finalContrast = forcedContrast;
              console.log(`   ✅ [AGGRESSIVE] Forced black/white: ${forcedContrast.toFixed(2)}:1 >= ${target.toFixed(2)}:1 (strict compliance achieved)`);
            }
            
            // Apply the final color (only if it meets target)
            console.log(`   🎯 [AGGRESSIVE] Applying final color: FG=rgb(${finalFg.map(v => Math.round(v)).join(",")}), Contrast=${finalContrast.toFixed(2)}:1, Target=${target.toFixed(2)}:1`);
            el.style.setProperty("color", `rgb(${finalFg.join(",")})`, "important");
            console.log(
              `   ✅ [AGGRESSIVE] Strict compliance achieved: ${finalContrast.toFixed(2)}:1 >= ${target.toFixed(2)}:1`
            );
            
            // Compare with AI prediction if available
            if (aiPrediction && aiPrediction.expectedContrast) {
              const aiExpected = aiPrediction.expectedContrast;
              const aiError = Math.abs(finalContrast - aiExpected);
              console.log(`   🤖 [AI COMPARISON] AI Expected: ${aiExpected.toFixed(2)}:1, Actual: ${finalContrast.toFixed(2)}:1, Error: ${aiError.toFixed(2)}`);
              if (aiError > 1.0) {
                console.warn(`   🚨 [AI ERROR] AI prediction error is LARGE: ${aiError.toFixed(2)}:1 difference`);
              }
            }

            stats.corrected++;
            el.setAttribute("data-ai-contrast-fixed", "true");
            el.setAttribute("data-original-contrast", cr.toFixed(2));
            el.setAttribute("data-new-contrast", finalContrast.toFixed(2));
            el.setAttribute("data-fix-type", "text-color-only");
            el.setAttribute("data-ai-normal-fg", `rgb(${finalFg.join(",")})`);
            el.setAttribute("data-ai-normal-bg", `rgb(${bg.join(",")})`);
            el.title = `✨ AI optimized contrast\nOriginal: ${cr.toFixed(2)}:1\nCorrected: ${finalContrast.toFixed(2)}:1\nComfort score: ${comfortScore.toFixed(3)}`;
            scannedElements.add(el);
            return { flagged: true, corrected: true, skipped: false, error: false };
          } catch (aggressiveError) {
            console.error(`❌ [AGGRESSIVE] Error in aggressive adjustment:`, aggressiveError);
            console.error(`   Element: ${el.tagName}, FG: [${fg.join(",")}], BG: [${bg.join(",")}]`);
            // Fallback to black/white (strict enforcement)
            const bgLum = relLuminance(bg);
            const optimalFg = bgLum > 0.5 ? [0, 0, 0] : [255, 255, 255];
            const optimalContrast = wcagContrast(optimalFg, bg);
            
            // STRICT ENFORCEMENT: Only apply if black/white meets target
            if (optimalContrast < target) {
              console.error(`   🚨 [AGGRESSIVE] FAIL: Error fallback black/white (${optimalContrast.toFixed(2)}:1) cannot meet target ${target.toFixed(2)}:1. Correction not applied.`);
              return { flagged: true, corrected: false, skipped: false, error: false };
            }
            
            el.style.setProperty("color", `rgb(${optimalFg.join(",")})`, "important");
            console.log(`   ✅ [AGGRESSIVE] Error fallback black/white: ${optimalContrast.toFixed(2)}:1 >= ${target.toFixed(2)}:1 (strict compliance achieved)`);
            stats.corrected++;
            el.setAttribute("data-ai-contrast-fixed", "true");
            el.setAttribute("data-original-contrast", cr.toFixed(2));
            el.setAttribute("data-new-contrast", optimalContrast.toFixed(2));
            el.setAttribute("data-fix-type", "text-color-only");
            scannedElements.add(el);
            return { flagged: true, corrected: true, skipped: false, error: false };
          }
        }
      } else {
        // Not auto-correcting, just flagging - apply visual highlighting
        el.title = `⚠️ ${contrastInfo}\nComfort score: ${comfortScore.toFixed(3)}`;
        
        // Apply red outline to highlight low-contrast elements
        if (!el.hasAttribute("data-ai-original-outline")) {
          const originalOutline = getComputedStyle(el).outline || "none";
          el.setAttribute("data-ai-original-outline", originalOutline);
        }
        
        // Apply red border/outline to make the issue visible
        el.style.setProperty("outline", "2px solid #ff0000", "important");
        el.style.setProperty("outline-offset", "2px", "important");
        el.setAttribute("data-ai-contrast-flagged", "true");
        el.setAttribute("data-ai-contrast-ratio", cr.toFixed(2));
        
        scannedElements.add(el);
        return { flagged: true, corrected: false, skipped: false, error: false };
      }
    }

    // Element doesn't need flagging (cr >= target)
    scannedElements.add(el);
    return { flagged: false, corrected: false, skipped: false, error: false };
  } catch (error) {
    console.error(`❌ Error processing element ${el.tagName}:`, error);
    stats.errors++;
    scannedElements.add(el);
    return { flagged: false, corrected: false, skipped: false, error: true };
  }
}

let scannedElements = new WeakSet();

async function scanWithAI(comfortScale = 0.9, autoCorrect = false) {
  if (scanInProgress) {
    console.log("⏳ Scan already in progress...");
    return { error: "Scan already in progress" };
  }

  scanInProgress = true;
  const stats = {
    flagged: 0,
    corrected: 0,
    errors: 0,
    skipped: 0
  };

  // Reset AI accuracy stats for this scan
  aiAccuracyStats = {
    totalPredictions: 0,
    correctPredictions: 0,
    incorrectPredictions: 0,
    predictions: [],
    errors: [],
    mistakes: []
  };
  
  console.log("\n" + "=".repeat(80));
  console.log("🔍 STARTING NEW SCAN - AI Model Accuracy Tracking Enabled");
  console.log("=".repeat(80));

  if (mutationObserver !== null) {
    stopObservingDynamicContent();
  }

  scannedElements = new WeakSet();

  try {
    // STEP 1: Pre-scan background mapping - analyze all sections before processing elements
    console.log("📋 STEP 1: Analyzing all sections and their z-index values...");
    analyzeSections();

    console.log("🔍 Checking API availability...");
    const apiHealth = await checkAPIHealth();
    
    // Set apiAvailable based on health check result
    apiAvailable = apiHealth !== null && apiHealth !== false;

    if (!apiHealth) {
      console.warn("⚠️ API is not available, using fallback WCAG-only mode");
      console.log(
        "   💡 To enable AI corrections, start the Flask API server: cd api && python app.py"
      );
    } else {
      console.log("✅ API is available, using AI-enhanced mode");
      if (apiHealth.model_type) {
        console.log(`   📊 API Model Type: ${apiHealth.model_type}`);
        console.log(`   📊 API Model Features: ${apiHealth.model_features}`);
      }
    }

    let target;
    if (comfortScale <= 0.5) {
      target = 4.5 + comfortScale * 7;
    } else {
      target = 8.0 + (comfortScale - 0.5) * 16;
    }
    // Store globally so other functions can access it
    currentTargetContrast = target;
    currentComfortScale = comfortScale;
    console.log(`🎯 Comfort Scale: ${comfortScale}`);
    console.log(`🎯 Target contrast ratio: ${target.toFixed(2)}:1 (calculated from comfort scale ${comfortScale})`);
    console.log(`🎯 Auto-correct mode: ${autoCorrect}`);
    console.log(`🎯 [scanWithAI] TARGET CONTRAST SET TO: ${target.toFixed(2)}:1 - All corrections must respect this target!`);

    // STEP 2: Get all sections sorted by z-index (lowest to highest)
    console.log("📋 STEP 2: Getting sections sorted by z-index...");
    const sectionsSorted = getSectionsSortedByZIndex();
    console.log(`   ✅ Found ${sectionsSorted.length} sections to process`);

    // STEP 3: Process each section in z-index order (lowest to highest)
    for (let sectionIdx = 0; sectionIdx < sectionsSorted.length; sectionIdx++) {
      const section = sectionsSorted[sectionIdx];
      
      try {
        // Get section info including z-index
        const sectionInfo = sectionBackgroundCache.get(section);
        const zIndex = sectionInfo ? sectionInfo.zIndex : 0;
        
        console.log(`\n📦 Processing Section ${sectionIdx + 1}/${sectionsSorted.length} (z-index: ${zIndex}, tag: ${section.tagName.toLowerCase()})`);
        
        // Scan section's background color
        if (sectionInfo) {
          console.log(`   🎨 Section background: ${sectionInfo.color} (alpha: ${sectionInfo.alpha}, isImage: ${sectionInfo.isImage})`);
        }
        
        // STEP 4: Get all elements within this section
        const sectionElements = getElementsInSection(section);
        console.log(`   📊 Found ${sectionElements.length} elements in this section`);
        
        if (sectionElements.length === 0) {
          continue;
        }
        
        // STEP 5: Process elements within this section (text, links, hyperlinks, colors)
        const batchSize = 50;
        for (let i = 0; i < sectionElements.length; i += batchSize) {
          const batch = sectionElements.slice(i, i + batchSize);
          
          await Promise.all(
            batch.map(async (el) => {
              await processElementForContrast(
                el,
                target,
                comfortScale,
                autoCorrect,
                apiAvailable,
                scannedElements,
                stats
              );
            })
          );
        }
      } catch (sectionError) {
        console.error(`❌ Error processing section ${section.tagName}:`, sectionError);
        stats.errors++;
      }
    }
    
    // Process any remaining elements that weren't in any section
    console.log("\n📋 STEP 6: Processing elements not in any section...");
    const allElements = getAllElements();
    const elementsInSections = new Set();
    sectionsSorted.forEach(section => {
      const sectionEls = getElementsInSection(section);
      sectionEls.forEach(el => elementsInSections.add(el));
    });
    
    const orphanElements = allElements.filter(el => !elementsInSections.has(el));
    console.log(`   📊 Found ${orphanElements.length} orphan elements to process`);
    
    if (orphanElements.length > 0) {
      const batchSize = 50;
      for (let i = 0; i < orphanElements.length; i += batchSize) {
        const batch = orphanElements.slice(i, i + batchSize);
        
        await Promise.all(
          batch.map(async (el) => {
            await processElementForContrast(
              el,
              target,
              comfortScale,
              autoCorrect,
              apiAvailable,
              scannedElements,
              stats
            );
          })
        );
      }
    }
    
    // All element processing is now done via processElementForContrast function
    // which handles text, links, hyperlinks, and their colors within each section
    
    console.log("\n✅ Section-based scanning complete!");
    console.log(`   📊 Processed ${sectionsSorted.length} sections in z-index order`);
    
    // Print AI Model Accuracy Summary
    console.log("\n" + "=".repeat(80));
    console.log("📊 AI MODEL ACCURACY SUMMARY");
    console.log("=".repeat(80));
    console.log(`   Total Predictions: ${aiAccuracyStats.totalPredictions}`);
    console.log(`   Correct Predictions: ${aiAccuracyStats.correctPredictions}`);
    console.log(`   Incorrect Predictions: ${aiAccuracyStats.incorrectPredictions}`);
    if (aiAccuracyStats.totalPredictions > 0) {
      const accuracyPercent = (aiAccuracyStats.correctPredictions / aiAccuracyStats.totalPredictions * 100).toFixed(2);
      console.log(`   Accuracy: ${accuracyPercent}%`);
    }
    console.log(`   API Errors: ${aiAccuracyStats.errors.length}`);
    
    if (aiAccuracyStats.incorrectPredictions > 0) {
      console.log("\n   🚨 PYTHON MODEL MISTAKES DETECTED:");
      console.log(`   - ${aiAccuracyStats.incorrectPredictions} predictions disagreed with WCAG assessment`);
      console.log(`   - Detailed mistake information below:\n`);
      
      if (aiAccuracyStats.mistakes && aiAccuracyStats.mistakes.length > 0) {
        aiAccuracyStats.mistakes.forEach((mistake, idx) => {
          console.log(`   ${idx + 1}. MISTAKE #${idx + 1}:`);
          console.log(`      Element: ${mistake.element} "${mistake.elementText}"`);
          console.log(`      WCAG Assessment: ${mistake.wcagAssessment} (Contrast: ${mistake.contrast.toFixed(2)}:1, Target: ${mistake.target.toFixed(2)}:1)`);
          console.log(`      AI Assessment: ${mistake.aiAssessment} (Comfort Score: ${mistake.comfortScore.toFixed(3)})`);
          console.log(`      Difference from Target: ${mistake.difference.toFixed(2)}:1`);
          console.log(`      Foreground: ${mistake.fg}`);
          console.log(`      Background: ${mistake.bg}`);
          console.log(`      Element Type: ${mistake.elementType}, Font: ${mistake.fontSize}px/${mistake.fontWeight}`);
          console.log(`      Scale: ${mistake.scale}`);
          if (mistake.expectedContrast) {
            console.log(`      AI Expected Contrast: ${mistake.expectedContrast.toFixed(2)}:1`);
            const expectedError = Math.abs(mistake.expectedContrast - mistake.contrast);
            console.log(`      Expected Contrast Error: ${expectedError.toFixed(2)}:1`);
          }
          console.log(`      ---`);
        });
      } else {
        console.log(`   - Review logs above for details on each mistake`);
      }
    }
    
    if (aiAccuracyStats.errors.length > 0) {
      console.log("\n   ⚠️  API ERRORS:");
      aiAccuracyStats.errors.slice(0, 5).forEach((error, idx) => {
        console.log(`   ${idx + 1}. ${error.error} (Timestamp: ${error.timestamp})`);
      });
      if (aiAccuracyStats.errors.length > 5) {
        console.log(`   ... and ${aiAccuracyStats.errors.length - 5} more errors`);
      }
    }
    
    // Analyze prediction errors in detail
    if (aiAccuracyStats.predictions.length > 0) {
      console.log("\n   📈 PREDICTION ANALYSIS:");
      const predictionsWithExpectedContrast = aiAccuracyStats.predictions.filter(p => p.output.expected_contrast);
      if (predictionsWithExpectedContrast.length > 0) {
        const avgResponseTime = aiAccuracyStats.predictions.reduce((sum, p) => sum + p.responseTime, 0) / aiAccuracyStats.predictions.length;
        console.log(`   - Average Response Time: ${avgResponseTime.toFixed(2)}ms`);
        console.log(`   - Predictions with Expected Contrast: ${predictionsWithExpectedContrast.length}`);
      }
    }
    
    console.log("=".repeat(80) + "\n");
    
    const result = {
      flagged: stats.flagged,
      corrected: stats.corrected,
      total: allElements.length,
      skipped: stats.skipped,
      errors: stats.errors,
      apiAvailable: apiAvailable !== false,
      aiAccuracy: {
        totalPredictions: aiAccuracyStats.totalPredictions,
        correctPredictions: aiAccuracyStats.correctPredictions,
        incorrectPredictions: aiAccuracyStats.incorrectPredictions,
        accuracyPercent: aiAccuracyStats.totalPredictions > 0 
          ? (aiAccuracyStats.correctPredictions / aiAccuracyStats.totalPredictions * 100).toFixed(2)
          : 0,
        errors: aiAccuracyStats.errors.length
      }
    };

    console.log(`✅ Scan complete - Flagged: ${stats.flagged} Corrected: ${stats.corrected} Total: ${allElements.length}`);
    console.log("✅ Scan complete (full result):", result);

    // After main scan, check and fix inactive tab states
    if (autoCorrect) {
      console.log(`\n🔍 Checking inactive tab states...`);
      try {
        await fixInactiveTabStates(target, autoCorrect);
      } catch (error) {
        console.warn(`⚠️ Error checking inactive tab states:`, error);
      }
    }

    showNotification(result, autoCorrect);

    // CRITICAL: After scan completes, apply comprehensive hover logic to all interactive elements
    // This handles buttons, text links, menu items, footer links, etc.
    if (autoCorrect) {
      setTimeout(() => {
        initHoverCorrection(target);
      }, 200); // Delay to ensure all corrections are applied first
    }

    if (autoCorrect) {
      setTimeout(() => {
        startObservingDynamicContent();
      }, 1000);
    }

    return result;
  } catch (error) {
    console.error("❌ Error during scan:", error);
    stats.errors++;
    return {
      flagged: stats.flagged,
      corrected: stats.corrected,
      total: 0,
      skipped: stats.skipped,
      errors: stats.errors,
      apiAvailable: apiAvailable !== false,
      error: error.message,
    };
  } finally {
    scanInProgress = false;
  }
}

// Old element processing code has been removed and replaced with processElementForContrast function
// All element processing now happens section-by-section based on z-index order

// Extended hover logic for interactive elements

// Utility: Parse RGB string to array
// Defensive: handles null, undefined, transparent, inherit, none, gradients, and malformed input
function parseRGBString(rgb) {
  // Handle null, undefined, or empty string
  if (!rgb || typeof rgb !== "string") {
    return [0, 0, 0, 0]; // fully transparent fallback
  }

  // Handle gradient strings first (linear-gradient, radial-gradient, etc.)
  // This catches gradients before they get processed as other formats
  if (
    rgb.trim().toLowerCase().startsWith("linear-gradient") ||
    rgb.trim().toLowerCase().startsWith("radial-gradient") ||
    rgb.trim().toLowerCase().startsWith("conic-gradient") ||
    rgb.trim().toLowerCase().startsWith("repeating-linear-gradient") ||
    rgb.trim().toLowerCase().startsWith("repeating-radial-gradient")
  ) {
    return [0, 0, 0, 1]; // Return opaque black for gradient backgrounds
  }

  // Handle CSS keywords that don't parse as RGB
  const normalized = rgb.trim().toLowerCase();
  if (
    normalized === "transparent" ||
    normalized === "inherit" ||
    normalized === "none" ||
    normalized === "initial" ||
    normalized === "unset" ||
    normalized === "revert"
  ) {
    return [0, 0, 0, 0]; // fully transparent fallback
  }

  // Handle other gradient/image strings (catch-all)
  if (
    normalized.includes("gradient") ||
    normalized.includes("url(") ||
    normalized.includes("image")
  ) {
    // Could be a gradient or image - return opaque black as safe fallback
    return [0, 0, 0, 1];
  }

  // Try to match rgb/rgba format
  const rgbaMatch = rgb.match(/rgba?\(([^)]+)\)/);
  if (rgbaMatch) {
    const parts = rgbaMatch[1].split(",").map((v) => parseFloat(v.trim()));
    if (parts.length >= 3) {
      // Ensure we have 4 values (add alpha if missing)
      if (parts.length === 3) {
        parts.push(1); // Add alpha = 1 for rgb() format
      }
      // Clamp values to valid ranges
      return [
        Math.max(0, Math.min(255, parts[0])),
        Math.max(0, Math.min(255, parts[1])),
        Math.max(0, Math.min(255, parts[2])),
        Math.max(0, Math.min(1, parts[3] || 1)),
      ];
    }
  }

  // Fallback: return transparent black if we can't parse it
  return [0, 0, 0, 0];
}

// Old duplicate code removed - the rest of SECTION 7.5 continues below

// Utility: Convert RGB array to string
function toRGBString(r, g, b) {
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
}

// Utility: Adjust luminance by factor
function adjustLuminance(rgb, factor) {
  const [r, g, b] = parseRGBString(rgb);
  return toRGBString(
    Math.min(255, Math.max(0, r * factor)),
    Math.min(255, Math.max(0, g * factor)),
    Math.min(255, Math.max(0, b * factor))
  );
}

// Utility: Calculate relative luminance (WCAG)
function calculateLuminance(rgb) {
  const [r, g, b] = parseRGBString(rgb).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Utility: Calculate contrast ratio (WCAG)
function calculateContrastRatio(fg, bg) {
  const L1 = calculateLuminance(fg);
  const L2 = calculateLuminance(bg);
  return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
}

// Core hover logic application
function applyHoverLogic(elements, targetContrast = null) {
  // Use global target if not provided (respects comfort scale)
  if (targetContrast === null) {
    targetContrast = currentTargetContrast || 8.0;
  }
  elements.forEach((el) => {
    // Skip if already processed (check both property and data attribute for persistence)
    if (
      el._aiHoverLogicApplied ||
      el.getAttribute("data-hover-bound") === "true"
    ) {
      return;
    }

    // Skip if element is not in DOM
    if (!el || !el.nodeType || !document.contains(el)) {
      return;
    }

    try {
      const computed = getComputedStyle(el);

      // CRITICAL: Use stored corrected colors from data attributes (set by scanWithAI)
      // These represent the CORRECTED (high-contrast) normal state
      const storedFg = el.getAttribute("data-ai-normal-fg");
      const storedBg = el.getAttribute("data-ai-normal-bg");

      // Get current colors (prefer stored corrected, fallback to computed)
      let fg = storedFg || computed.color;
      let bg = storedBg || computed.backgroundColor;

      // CRITICAL: Verify normal state meets target contrast before calculating hover
      // If stored colors don't meet target, correct them first
      const fgParsed = parseCSSColorToRGBA(fg, [0, 0, 0]);
      const bgParsed = parseCSSColorToRGBA(bg, [0, 0, 0, 0]);
      const fgRGB = fgParsed.slice(0, 3);
      const bgRGB = bgParsed[3] > 0.5 ? bgParsed.slice(0, 3) : null;

      // CRITICAL: Get blended background (full RGBA) for accurate contrast calculation
      const effectiveBgRGBA = getEffectiveBackgroundRGBA(el);
      const effectiveBgRGB = effectiveBgRGBA.slice(0, 3);
      const effectiveBgAlpha = effectiveBgRGBA[3];
      const finalBgForCheck = bgRGB || effectiveBgRGB;

      // Check if normal state meets target
      const normalContrast = wcagContrast(fgRGB, finalBgForCheck);

      if (normalContrast < targetContrast) {
        // Normal state doesn't meet target - correct it first
        console.error(
          `   🚨 [NORMAL STATE] FAIL: Normal state contrast ${normalContrast.toFixed(
            2
          )}:1 < Visual Comfort Sensitivity target ${targetContrast.toFixed(
            2
          )}:1, correcting before hover calculation`
        );

        // Use adjustColorToContrast to get corrected colors
        const correctedFgRGB = adjustColorToContrast(
          fgRGB,
          finalBgForCheck,
          targetContrast
        );
        const correctedFg = `rgb(${correctedFgRGB
          .map((v) => Math.round(v))
          .join(",")})`;

        // Update stored colors
        fg = correctedFg;
        el.setAttribute("data-ai-normal-fg", correctedFg);
        el.setAttribute("data-corrected-fg", correctedFg);

        // CRITICAL: Only adjust existing colors - never add backgrounds
        // Apply corrected text color
        el.style.setProperty("color", correctedFg, "important");
        // Only adjust background if element already has one (never add new backgrounds)
        const hasExistingBg = hasExplicitBackground(el);
        if (hasExistingBg && bgRGB) {
          const correctedBgStr = `rgb(${bgRGB
            .map((v) => Math.round(v))
            .join(",")})`;
          el.style.setProperty("background-color", correctedBgStr, "important");
          el.setAttribute("data-ai-normal-bg", correctedBgStr);
          el.setAttribute("data-corrected-bg", correctedBgStr);
          bg = correctedBgStr;
        }

        // Verify correction meets strict target
        const correctedContrast = wcagContrast(correctedFgRGB, finalBgForCheck);
        if (correctedContrast >= targetContrast) {
          console.log(
            `   ✅ Corrected normal state: ${normalContrast.toFixed(
              2
            )}:1 → ${correctedContrast.toFixed(2)}:1 (strict compliance achieved)`
          );
        } else {
          // Target not met - force black/white (maximum possible contrast)
          const bgLum = relLuminance(finalBgForCheck);
          const forcedFgRGB = bgLum > 0.5 ? [0, 0, 0] : [255, 255, 255];
          const forcedContrast = wcagContrast(forcedFgRGB, finalBgForCheck);
          const forcedFg = `rgb(${forcedFgRGB.join(",")})`;
          
          // Apply forced black/white
          fg = forcedFg;
          correctedFgRGB[0] = forcedFgRGB[0];
          correctedFgRGB[1] = forcedFgRGB[1];
          correctedFgRGB[2] = forcedFgRGB[2];
          el.style.setProperty("color", forcedFg, "important");
          el.setAttribute("data-ai-normal-fg", forcedFg);
          el.setAttribute("data-corrected-fg", forcedFg);
          
          if (forcedContrast < targetContrast) {
            const shortBy = targetContrast - forcedContrast;
            console.error(
              `   🚨 [NORMAL STATE] FAIL: Target ${targetContrast.toFixed(2)}:1 is physically impossible. Forced black/white gives ${forcedContrast.toFixed(2)}:1 (short by ${shortBy.toFixed(2)}:1)`
            );
          } else {
            console.log(
              `   ✅ [NORMAL STATE] Forced black/white: ${forcedContrast.toFixed(2)}:1 >= ${targetContrast.toFixed(2)}:1 (strict compliance achieved)`
            );
          }
        }
        
        // Update fgRGB for hover calculation (use corrected color)
        fgRGB[0] = correctedFgRGB[0];
        fgRGB[1] = correctedFgRGB[1];
        fgRGB[2] = correctedFgRGB[2];
      }

      // Store corrected colors if not already stored
      if (storedFg) {
        el.setAttribute("data-corrected-fg", storedFg);
      } else {
        el.setAttribute("data-corrected-fg", fg);
      }

      if (storedBg) {
        el.setAttribute("data-corrected-bg", storedBg);
      } else {
        el.setAttribute("data-corrected-bg", bg);
      }

      // Check if element has solid background (re-check since colors may have been corrected)
      const hasSolidBg = bgRGB !== null;

      // CRITICAL: Calculate hover colors that meet target contrast (force black/white if target is impossible)
      // Use the already-parsed RGB values (may have been updated if correction was needed)
      const finalBgRGB = bgRGB || effectiveBgRGB;

      // Calculate hover colors using contrast-aware algorithm
      let hoverFgRGB = [...fgRGB];
      let hoverBgRGB = bgRGB ? [...bgRGB] : null;

      if (hasSolidBg && bgRGB) {
        // Element has solid background - adjust both background and text
        // Step 1: Darken/lighten background for hover effect
        const [h, s, l] = rgbToHsl(bgRGB[0], bgRGB[1], bgRGB[2]);
        const bgLum = relLuminance(bgRGB);

        // Darken light backgrounds, lighten dark backgrounds (standard UX)
        let hoverL =
          bgLum > 0.5 ? Math.max(0, l - 0.12) : Math.min(1, l + 0.12);
        hoverBgRGB = hslToRgb(h, s, hoverL);

        // Step 2: Calculate optimal text color for hover background
        const hoverBgLum = relLuminance(hoverBgRGB);
        const optimalHoverFg = hoverBgLum > 0.5 ? [0, 0, 0] : [255, 255, 255];
        let hoverContrast = wcagContrast(optimalHoverFg, hoverBgRGB);
        
        // Check if target is physically achievable for this hover background
        const hoverBgCrBlack = wcagContrast([0, 0, 0], hoverBgRGB);
        const hoverBgCrWhite = wcagContrast([255, 255, 255], hoverBgRGB);
        const maxPossibleHoverContrast = Math.max(hoverBgCrBlack, hoverBgCrWhite);
        const hoverTargetAchievable = maxPossibleHoverContrast >= targetContrast;
        
        if (!hoverTargetAchievable && hoverContrast < targetContrast) {
          console.error(
            `   🚨 [HOVER] FAIL: Target ${targetContrast.toFixed(2)}:1 is physically impossible for hover state.`
          );
          console.error(
            `   🚨 [HOVER] Max possible hover contrast: ${maxPossibleHoverContrast.toFixed(2)}:1. Forcing black/white (maximum possible).`
          );
          // Force black/white for maximum possible contrast
          hoverFgRGB = hoverBgLum > 0.5 ? [0, 0, 0] : [255, 255, 255];
          hoverContrast = maxPossibleHoverContrast;
        }

        // Step 3: If optimal doesn't meet target, adjust background further (only if target is achievable)
        if (hoverContrast < targetContrast && hoverTargetAchievable) {
          let attempts = 0;
          while (hoverContrast < targetContrast && attempts < 20) {
            if (hoverBgLum > 0.5) {
              // Lighten background further for black text
              hoverL = Math.min(1, hoverL + 0.05);
            } else {
              // Darken background further for white text
              hoverL = Math.max(0, hoverL - 0.05);
            }
            hoverBgRGB = hslToRgb(h, s, hoverL);
            hoverContrast = wcagContrast(optimalHoverFg, hoverBgRGB);
            attempts++;

            if (hoverL <= 0 || hoverL >= 1) break;
          }

          // If still below target but target is achievable, try pure black/white
          if (hoverContrast < targetContrast) {
            const pureBlackContrast = wcagContrast([0, 0, 0], [255, 255, 255]);
            const pureWhiteContrast = wcagContrast([255, 255, 255], [0, 0, 0]);
            // Use the combination with highest contrast
            if (pureBlackContrast > pureWhiteContrast) {
              hoverBgRGB = [255, 255, 255];
              hoverFgRGB = [0, 0, 0];
            } else {
              hoverBgRGB = [0, 0, 0];
              hoverFgRGB = [255, 255, 255];
            }
            hoverContrast = wcagContrast(hoverFgRGB, hoverBgRGB);
          } else {
            hoverFgRGB = optimalHoverFg;
          }
        } else {
          // Target is impossible - force black/white (already handled above)
          if (hoverContrast < targetContrast && !hoverTargetAchievable) {
            // Black/white already forced above, hoverFgRGB and hoverContrast already set
          } else {
            // Target met - use optimal foreground
            hoverFgRGB = optimalHoverFg;
          }
        }

        // Convert to RGB strings
        hoverBg = `rgb(${hoverBgRGB.map((v) => Math.round(v)).join(",")})`;
        hoverFg = `rgb(${hoverFgRGB.map((v) => Math.round(v)).join(",")})`;
      } else {
        // Text link (no solid background) - only adjust text color
        // CRITICAL: Use blended background for hover calculation
        const effectiveBgLum = relLuminance(effectiveBgRGB);

        // Calculate optimal hover text color for blended background
        const optimalHoverFg =
          effectiveBgLum > 0.5 ? [0, 0, 0] : [255, 255, 255];
        let hoverContrast = wcagContrast(optimalHoverFg, effectiveBgRGB);

        // SAFEGUARD: Never darken text on hover if background has transparency (alpha < 1)
        // This prevents dulling of text over semi-transparent backgrounds
        const shouldAvoidDarkening = effectiveBgAlpha < 1;

        // If optimal doesn't meet target, try to lighten/darken slightly for subtle difference
        if (hoverContrast >= targetContrast * 1.2) {
          // We have headroom - try subtle variation
          if (effectiveBgLum > 0.5) {
            // Light background - use dark text, but avoid if transparency exists
            hoverFgRGB = shouldAvoidDarkening ? [50, 50, 50] : [10, 10, 10]; // Less dark if transparent
          } else {
            // Dark background - use light text
            hoverFgRGB = [250, 250, 250]; // Slightly off-white
          }
          const testContrast = wcagContrast(hoverFgRGB, effectiveBgRGB);
          if (testContrast >= targetContrast) {
            // Use subtle variation
          } else {
            hoverFgRGB = optimalHoverFg;
          }
        } else {
          hoverFgRGB = optimalHoverFg;
        }

        hoverFg = `rgb(${hoverFgRGB.map((v) => Math.round(v)).join(",")})`;
        hoverBg = null; // No background change for text links
      }

      // Final verification: ensure hover colors meet target (using blended background)
      const finalHoverBg = hoverBgRGB || effectiveBgRGB;
      let finalHoverContrast = wcagContrast(hoverFgRGB, finalHoverBg);

      // SAFEGUARD: If contrast below target (comfort score < 1.0), adjust to meet strict target
      // Calculate comfort score based on hover contrast (ratio of actual to target)
      const hoverComfortScore = finalHoverContrast / targetContrast;

      if (hoverComfortScore < 1.0) {
        console.log(
          `   🔧 [HOVER SAFEGUARD] Contrast below target (comfort score ${hoverComfortScore.toFixed(
            2
          )} < 1.0), adjusting to meet strict target...`
        );

        // Brighten text by increasing luminance by 10%
        const currentLum = relLuminance(hoverFgRGB);
        const targetLum = Math.min(1, currentLum * 1.1);

        // Convert to HSL, adjust lightness, convert back
        const [h, s, l] = rgbToHsl(hoverFgRGB[0], hoverFgRGB[1], hoverFgRGB[2]);
        const newL = Math.min(1, l * 1.1); // Increase lightness by 10%
        const brightenedRGB = hslToRgb(h, s, newL);

        // Verify contrast meets strict target (must be >= targetContrast)
        const brightenedContrast = wcagContrast(brightenedRGB, finalHoverBg);
        if (brightenedContrast >= targetContrast) {
          hoverFgRGB = brightenedRGB;
          hoverFg = `rgb(${hoverFgRGB.map((v) => Math.round(v)).join(",")})`;
          finalHoverContrast = brightenedContrast; // Update contrast after brightening
          console.log(
            `   ✅ [HOVER SAFEGUARD] Strict compliance achieved after adjustment: contrast ${brightenedContrast.toFixed(
              2
            )}:1 >= ${targetContrast.toFixed(2)}:1`
          );
        } else {
          console.error(
            `   🚨 [HOVER SAFEGUARD] FAIL: Brightening adjustment insufficient: ${brightenedContrast.toFixed(2)}:1 < Visual Comfort Sensitivity target ${targetContrast.toFixed(2)}:1, will force optimal colors`
          );
        }
      }

      // Final verification: ensure hover colors meet target (re-check after brightening)

      if (finalHoverContrast < targetContrast) {
        console.error(
          `   🚨 [HOVER] FAIL: Hover contrast ${finalHoverContrast.toFixed(
            2
          )}:1 < Visual Comfort Sensitivity target ${targetContrast.toFixed(2)}:1, forcing optimal colors (black/white)`
        );
        const finalBgLum = relLuminance(finalHoverBg);

        // SAFEGUARD: Never darken text on hover if background has transparency
        if (effectiveBgAlpha < 1 && finalBgLum > 0.5) {
          // Background is transparent and light - prefer lightening text instead of darkening
          console.log(
            `   🔧 [HOVER SAFEGUARD] Background has transparency (alpha=${effectiveBgAlpha.toFixed(
              2
            )}), avoiding darkening text`
          );
          hoverFgRGB = [255, 255, 255]; // Use white text
          if (hasSolidBg) hoverBgRGB = [0, 0, 0]; // Dark background for contrast
        } else {
          // Standard logic
          if (finalBgLum > 0.5) {
            hoverFgRGB = [0, 0, 0];
            if (hasSolidBg) hoverBgRGB = [255, 255, 255];
          } else {
            hoverFgRGB = [255, 255, 255];
            if (hasSolidBg) hoverBgRGB = [0, 0, 0];
          }
        }

        hoverFg = `rgb(${hoverFgRGB.map((v) => Math.round(v)).join(",")})`;
        if (hasSolidBg)
          hoverBg = `rgb(${hoverBgRGB.map((v) => Math.round(v)).join(",")})`;
      }

      // Store hover colors separately (independent from normal state)
      el.setAttribute("data-hover-fg", hoverFg);
      if (hasSolidBg) {
        el.setAttribute("data-hover-bg", hoverBg);
      }

      // Set up smooth transitions
      el.style.transition = "background-color 0.2s, color 0.2s";

      // Remove existing hover listeners if any
      if (el._aiHoverInExtended) {
        el.removeEventListener("mouseenter", el._aiHoverInExtended);
        el.removeEventListener("mouseleave", el._aiHoverOutExtended);
      }

      // Create hover event handlers with comprehensive logging and verification
      const hoverIn = async () => {
        if (!el || !el.nodeType || !document.contains(el)) return;

        const elementInfo = `${el.tagName} "${(el.textContent || "")
          .trim()
          .substring(0, 30)}"`;
        console.log(`\n🖱️  [EXTENDED HOVER IN] ${elementInfo}`);

        // [DEBUG BEFORE HOVER] - Get stored and computed state
        const storedFg =
          el.getAttribute("data-corrected-fg") ||
          el.getAttribute("data-ai-normal-fg") ||
          fg;
        const storedBg =
          el.getAttribute("data-corrected-bg") ||
          el.getAttribute("data-ai-normal-bg") ||
          bg;
        const beforeComputed = getComputedStyle(el);
        const beforeFg = parseCSSColorToRGBA(beforeComputed.color, [0, 0, 0]);
        const beforeBg = parseCSSColorToRGBA(
          beforeComputed.backgroundColor,
          [0, 0, 0, 0]
        );
        const beforeFgRGB = beforeFg.slice(0, 3);
        const beforeBgRGB = beforeBg.slice(0, 3);
        const beforeBgStr = `rgb(${beforeBgRGB.join(",")})`;
        const beforeContrast = wcagContrast(beforeFgRGB, beforeBgRGB);

        if (DEBUG_HOVER) {
          console.log(
            `   [DEBUG BEFORE HOVER] Stored FG=${storedFg}, Stored BG=${storedBg}`
          );
          console.log(
            `   [DEBUG BEFORE HOVER] Computed FG=${beforeFgRGB.join(
              ","
            )}, Computed BG=${beforeBgStr}, Contrast=${beforeContrast.toFixed(
              2
            )}:1`
          );
        }

        // [TRANSITION INTERFERENCE CHECK] - Temporarily disable transitions
        const originalTransition =
          el.style.transition || getComputedStyle(el).transition;
        if (originalTransition && originalTransition !== "none") {
          el.style.transition = "none";
          console.log(
            `   ⚙️  Temporarily disabled transitions for reliable hover application`
          );
        }

        // CRITICAL: Check stored data attributes before using outer scope variables
        // Priority: data-hover-fg > data-ai-hover-fg > data-corrected-fg > data-ai-normal-fg > outer hoverFg > fallback
        let actualHoverFg =
          el.getAttribute("data-hover-fg") ||
          el.getAttribute("data-ai-hover-fg") ||
          el.getAttribute("data-corrected-fg") ||
          el.getAttribute("data-ai-normal-fg") ||
          hoverFg ||
          null;

        // Priority: data-hover-bg > data-ai-hover-bg > data-corrected-bg > data-ai-normal-bg > outer hoverBg > fallback
        let actualHoverBg =
          el.getAttribute("data-hover-bg") ||
          el.getAttribute("data-ai-hover-bg") ||
          el.getAttribute("data-corrected-bg") ||
          el.getAttribute("data-ai-normal-bg") ||
          hoverBg ||
          null;

        // Apply hover styles with !important
        if (hasSolidBg && actualHoverBg) {
          el.style.setProperty("background-color", actualHoverBg, "important");
        } else if (hasSolidBg && !actualHoverBg) {
          // Last resort: try to get from storedBg
          const fallbackBg = storedBg;
          if (fallbackBg) {
            console.warn(
              `   ⚠️  [HOVER IN] hoverBg missing, using stored corrected BG: ${fallbackBg}`
            );
            el.style.setProperty("background-color", fallbackBg, "important");
            actualHoverBg = fallbackBg; // Use for validation
          } else {
            console.warn(
              `   ⚠️  [HOVER IN] hoverBg is null/undefined but hasSolidBg=true, no fallback available`
            );
          }
        }

        if (actualHoverFg) {
          el.style.setProperty("color", actualHoverFg, "important");
        } else {
          console.warn(
            `   ⚠️  [HOVER IN] hoverFg is null/undefined, using fallback`
          );
          actualHoverFg = "rgb(0, 0, 0)"; // Safe fallback
          el.style.setProperty("color", actualHoverFg, "important");
        }

        // Parse expected hover colors (using actual values from data attributes or fallbacks)
        const expectedHoverFgRGB = parseRGBString(actualHoverFg);

        let expectedHoverBgRGB = null;
        if (hasSolidBg && actualHoverBg) {
          expectedHoverBgRGB = parseRGBString(actualHoverBg);
        }

        // [RETRY AND TIMING HANDLING] - Delayed verification loop with async timeouts
        let afterFgRGB = beforeFgRGB;
        let afterBgRGB = beforeBgRGB;
        let afterBgStr = beforeBgStr;
        let fgMatch = false;
        let bgMatch = !hasSolidBg; // If no solid bg, consider it matched

        const maxAttempts = 5;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          // Wait for browser repaint cycle (16ms = ~60fps)
          await new Promise((r) => setTimeout(r, 16));

          // Force reflow
          void el.offsetHeight;

          // Check computed styles
          const computed = getComputedStyle(el);
          const computedFg = parseCSSColorToRGBA(computed.color, [0, 0, 0]);
          const computedBg = parseCSSColorToRGBA(
            computed.backgroundColor,
            [0, 0, 0, 0]
          );
          afterFgRGB = computedFg.slice(0, 3);
          afterBgRGB = computedBg.slice(0, 3);
          afterBgStr = `rgb(${afterBgRGB.join(",")})`;

          // Check foreground match
          fgMatch =
            Math.abs(afterFgRGB[0] - expectedHoverFgRGB[0]) < 5 &&
            Math.abs(afterFgRGB[1] - expectedHoverFgRGB[1]) < 5 &&
            Math.abs(afterFgRGB[2] - expectedHoverFgRGB[2]) < 5;

          // Check background match (if applicable)
          if (hasSolidBg && expectedHoverBgRGB) {
            bgMatch =
              Math.abs(afterBgRGB[0] - expectedHoverBgRGB[0]) < 5 &&
              Math.abs(afterBgRGB[1] - expectedHoverBgRGB[1]) < 5 &&
              Math.abs(afterBgRGB[2] - expectedHoverBgRGB[2]) < 5;
          }

          // Log each verification cycle (only in debug mode)
          if (DEBUG_HOVER) {
            console.log(
              `   🕒 Attempt #${attempt} - Computed FG: ${afterFgRGB.join(
                ","
              )}, Expected FG: ${expectedHoverFgRGB.join(",")} ${
                fgMatch ? "✅" : "❌"
              }`
            );
            if (hasSolidBg) {
              console.log(
                `   🕒 Attempt #${attempt} - Computed BG: ${afterBgStr}, Expected BG: ${
                  actualHoverBg || "none"
                } ${bgMatch ? "✅" : "❌"}`
              );
            }
          }

          // If both match, break early
          if (fgMatch && bgMatch) {
            break;
          }

          // Re-apply styles if not matched (except on last attempt)
          if (attempt < maxAttempts) {
            if (hasSolidBg && hoverBg) {
              el.style.setProperty("background-color", hoverBg, "important");
            }
            el.style.setProperty("color", hoverFg, "important");
          }
        }

        // [ROOT CAUSE IDENTIFICATION] - Classify failure reason
        if (fgMatch && bgMatch) {
          console.log(`   ✅ Delayed hover application succeeded`);
        } else {
          // Determine root cause
          const computed = getComputedStyle(el);
          const inlineFg = el.style.color;
          const inlineBg = el.style.backgroundColor;

          if (inlineFg && inlineFg.includes("important") && !fgMatch) {
            console.warn(
              `   ⚠️  Blocked by CSS specificity (FG: inline !important applied but computed doesn't match)`
            );
          } else if (
            inlineBg &&
            inlineBg.includes("important") &&
            hasSolidBg &&
            !bgMatch
          ) {
            console.warn(
              `   ⚠️  Blocked by CSS specificity (BG: inline !important applied but computed doesn't match)`
            );
          } else if (originalTransition && originalTransition !== "none") {
            console.warn(
              `   ⚠️  Blocked by transition timing (transition was: ${originalTransition})`
            );
          } else {
            console.warn(
              `   ⚠️  Blocked by style inheritance or other CSS rules`
            );
          }

          console.warn(
            `   🚫 Hover application blocked by higher CSS specificity or transition delay.`
          );
        }

        // Restore transitions after 100ms delay if styles match
        if (originalTransition && originalTransition !== "none") {
          setTimeout(() => {
            if (fgMatch && bgMatch) {
              el.style.transition = originalTransition;
              console.log(
                `   ⚙️  Restored transitions after successful hover application`
              );
            } else {
              el.style.transition = originalTransition;
              console.log(
                `   ⚙️  Restored transitions (hover may not be fully applied)`
              );
            }
          }, 100);
        }

        // Calculate final contrast
        const finalBgForContrast = hasSolidBg
          ? afterBgRGB
          : getEffectiveBackgroundRGBA(el).slice(0, 3);
        const finalContrast = wcagContrast(afterFgRGB, finalBgForContrast);

        if (DEBUG_HOVER) {
          console.log(
            `   [DEBUG AFTER HOVER APPLY] Applied FG=${hoverFg}, Applied BG=${
              hasSolidBg ? hoverBg : "none"
            }`
          );
          console.log(
            `   [DEBUG AFTER HOVER APPLY] Computed FG=${afterFgRGB.join(
              ","
            )}, Computed BG=${afterBgStr}, Hover Contrast=${finalContrast.toFixed(
              2
            )}:1`
          );
        }

        // [FINAL VERIFICATION] - Visual verification
        if (fgMatch && bgMatch && finalContrast >= targetContrast) {
          console.log(
            `   ✅ Verified applied hover state visually - FG=${afterFgRGB.join(
              ","
            )}, BG=${afterBgStr}, Contrast=${finalContrast.toFixed(2)}:1`
          );
        } else {
          console.warn(
            `   ❌ Hover state failed visually - FG=${afterFgRGB.join(
              ","
            )} (expected: ${actualHoverFg}), BG=${afterBgStr} (expected: ${
              hasSolidBg ? actualHoverBg || "none" : "none"
            }), Contrast=${finalContrast.toFixed(2)}:1`
          );
        }
      };

      const hoverOut = async () => {
        if (!el || !el.nodeType || !document.contains(el)) return;

        const elementInfo = `${el.tagName} "${(el.textContent || "")
          .trim()
          .substring(0, 30)}"`;
        console.log(`\n🖱️  [EXTENDED HOVER OUT] ${elementInfo}`);

        // [DEBUG BEFORE HOVER OUT] - Get current hover state
        const beforeComputed = getComputedStyle(el);
        const beforeFg = parseCSSColorToRGBA(beforeComputed.color, [0, 0, 0]);
        const beforeBg = parseCSSColorToRGBA(
          beforeComputed.backgroundColor,
          [0, 0, 0, 0]
        );
        const beforeFgRGB = beforeFg.slice(0, 3);
        const beforeBgRGB = beforeBg.slice(0, 3);
        const beforeBgStr = `rgb(${beforeBgRGB.join(",")})`;
        const beforeBgForContrast = hasSolidBg
          ? beforeBgRGB
          : getEffectiveBackgroundRGBA(el).slice(0, 3);
        const beforeContrast = wcagContrast(beforeFgRGB, beforeBgForContrast);

        if (DEBUG_HOVER) {
          console.log(
            `   [DEBUG BEFORE HOVER OUT] Current hover FG=${beforeFgRGB.join(
              ","
            )}, BG=${beforeBgStr}, Contrast=${beforeContrast.toFixed(2)}:1`
          );
        }

        // CRITICAL: Restore corrected normal colors (not original)
        // Priority: data-corrected-fg > data-ai-normal-fg > original fg
        const correctedFg =
          el.getAttribute("data-corrected-fg") ||
          el.getAttribute("data-ai-normal-fg") ||
          fg;
        const correctedBg =
          el.getAttribute("data-corrected-bg") ||
          el.getAttribute("data-ai-normal-bg") ||
          bg;

        // [RECALCULATION CONTROL] - Check if stored colors exist and are validated
        let shouldRecalculate = false;
        if (correctedFg && correctedBg) {
          // Defensive: ensure values are strings before parsing
          const storedFgRGB = parseRGBString(correctedFg || "rgb(0, 0, 0)");
          const storedBgRGB = parseRGBString(
            correctedBg || "rgb(255, 255, 255)"
          );
          const storedContrast = wcagContrast(storedFgRGB, storedBgRGB);

          if (storedContrast >= targetContrast) {
            console.log(
              `   ✅ Stored normal colors already validated (${storedContrast.toFixed(
                2
              )}:1 >= ${targetContrast.toFixed(2)}:1), skipping recalculation`
            );
            shouldRecalculate = false;
          } else {
            console.error(
              `   🚨 [HOVER OUT] FAIL: Stored normal colors below Visual Comfort Sensitivity target (${storedContrast.toFixed(
                2
              )}:1 < ${targetContrast.toFixed(2)}:1), will verify after restore`
            );
            shouldRecalculate = true; // Only recalculate if below target
          }
        } else {
          console.log(
            `   ⚠️  No stored corrected colors found, using fallback`
          );
          shouldRecalculate = false; // Don't recalculate if no stored colors
        }

        // [TRANSITION INTERFERENCE CHECK] - Temporarily disable transitions
        const originalTransition =
          el.style.transition || getComputedStyle(el).transition;
        if (originalTransition && originalTransition !== "none") {
          el.style.transition = "none";
          console.log(
            `   ⚙️  Temporarily disabled transitions for reliable hover restoration`
          );
        }

        // [RESTORATION LOG] - Log before restoring colors (key log to catch missing restores)
        console.log(
          `   🧭 Restoring hover-out to corrected state: FG=${correctedFg}, BG=${
            hasSolidBg ? correctedBg : "none"
          }`
        );

        // CRITICAL: Only adjust existing colors - never add backgrounds
        // Only adjust background if element already has one
        const hasExistingBg = hasExplicitBackground(el);
        if (hasExistingBg && hasSolidBg && correctedBg) {
          el.style.setProperty("background-color", correctedBg, "important");
        }
        el.style.setProperty("color", correctedFg, "important");

        // Parse expected restored colors (with defensive checks)
        let actualCorrectedFg = correctedFg;
        if (!actualCorrectedFg) {
          console.warn(
            `   ⚠️  [HOVER OUT] correctedFg is null/undefined, using fallback`
          );
          actualCorrectedFg = "rgb(0, 0, 0)"; // Safe fallback
        }
        let expectedFgRGB = parseRGBString(actualCorrectedFg);

        let expectedBgRGB = null;
        if (hasSolidBg && correctedBg) {
          expectedBgRGB = parseRGBString(correctedBg);
        } else if (hasSolidBg && !correctedBg) {
          console.warn(
            `   ⚠️  [HOVER OUT] correctedBg is null/undefined but hasSolidBg=true, skipping background`
          );
        }

        // [RETRY AND TIMING HANDLING] - Delayed verification loop with async timeouts
        let afterFgRGB = beforeFgRGB;
        let afterBgRGB = beforeBgRGB;
        let afterBgStr = beforeBgStr;
        let fgMatch = false;
        let bgMatch = !hasSolidBg; // If no solid bg, consider it matched

        const maxAttempts = 5;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          // Wait for browser repaint cycle (16ms = ~60fps)
          await new Promise((r) => setTimeout(r, 16));

          // Force reflow
          void el.offsetHeight;

          // Check computed styles
          const computed = getComputedStyle(el);
          const computedFg = parseCSSColorToRGBA(computed.color, [0, 0, 0]);
          const computedBg = parseCSSColorToRGBA(
            computed.backgroundColor,
            [0, 0, 0, 0]
          );
          afterFgRGB = computedFg.slice(0, 3);
          afterBgRGB = computedBg.slice(0, 3);
          afterBgStr = `rgb(${afterBgRGB.join(",")})`;

          // Check foreground match
          fgMatch =
            Math.abs(afterFgRGB[0] - expectedFgRGB[0]) < 5 &&
            Math.abs(afterFgRGB[1] - expectedFgRGB[1]) < 5 &&
            Math.abs(afterFgRGB[2] - expectedFgRGB[2]) < 5;

          // Check background match (if applicable)
          if (hasSolidBg && expectedBgRGB) {
            bgMatch =
              Math.abs(afterBgRGB[0] - expectedBgRGB[0]) < 5 &&
              Math.abs(afterBgRGB[1] - expectedBgRGB[1]) < 5 &&
              Math.abs(afterBgRGB[2] - expectedBgRGB[2]) < 5;
          }

          // Log each verification cycle
          console.log(
            `   🕒 Attempt #${attempt} - Computed FG: ${afterFgRGB.join(
              ","
            )}, Expected FG: ${expectedFgRGB.join(",")} ${
              fgMatch ? "✅" : "❌"
            }`
          );
          if (hasSolidBg) {
            console.log(
              `   🕒 Attempt #${attempt} - Computed BG: ${afterBgStr}, Expected BG: ${correctedBg} ${
                bgMatch ? "✅" : "❌"
              }`
            );
          }

          // If both match, break early
          if (fgMatch && bgMatch) {
            break;
          }

          // Re-apply styles if not matched (except on last attempt)
          if (attempt < maxAttempts) {
            if (hasSolidBg && correctedBg) {
              el.style.setProperty(
                "background-color",
                correctedBg,
                "important"
              );
            }
            el.style.setProperty("color", correctedFg, "important");
          }
        }

        // [ROOT CAUSE IDENTIFICATION] - Classify failure reason
        if (fgMatch && bgMatch) {
          console.log(`   ✅ Delayed hover restoration succeeded`);
        } else {
          // Determine root cause
          const computed = getComputedStyle(el);
          const inlineFg = el.style.color;
          const inlineBg = el.style.backgroundColor;

          if (inlineFg && inlineFg.includes("important") && !fgMatch) {
            console.warn(
              `   ⚠️  Blocked by CSS specificity (FG: inline !important applied but computed doesn't match)`
            );
          } else if (
            inlineBg &&
            inlineBg.includes("important") &&
            hasSolidBg &&
            !bgMatch
          ) {
            console.warn(
              `   ⚠️  Blocked by CSS specificity (BG: inline !important applied but computed doesn't match)`
            );
          } else if (originalTransition && originalTransition !== "none") {
            console.warn(
              `   ⚠️  Blocked by transition timing (transition was: ${originalTransition})`
            );
          } else {
            console.warn(
              `   ⚠️  Blocked by style inheritance or other CSS rules`
            );
          }

          console.warn(
            `   🚫 Hover restoration blocked by higher CSS specificity or transition delay.`
          );
        }

        // Restore transitions after 100ms delay if styles match
        if (originalTransition && originalTransition !== "none") {
          setTimeout(() => {
            if (fgMatch && bgMatch) {
              el.style.transition = originalTransition;
              console.log(
                `   ⚙️  Restored transitions after successful hover restoration`
              );
            } else {
              el.style.transition = originalTransition;
              console.log(
                `   ⚙️  Restored transitions (hover may not be fully restored)`
              );
            }
          }, 100);
        }

        // Calculate final contrast
        const finalBgForContrast = hasSolidBg
          ? afterBgRGB
          : getEffectiveBackgroundRGBA(el).slice(0, 3);
        const finalContrast = wcagContrast(afterFgRGB, finalBgForContrast);

        // [POST-RESTORE VERIFICATION LOG] - Key log to catch missing restores
        console.log(
          `   🧾 Post-restore verification → FG: ${afterFgRGB.join(
            ","
          )} BG: ${afterBgStr} Contrast: ${finalContrast.toFixed(2)}:1`
        );

        if (DEBUG_HOVER) {
          console.log(
            `   [DEBUG AFTER HOVER OUT RESTORE] Restored FG=${correctedFg}, Restored BG=${
              hasSolidBg ? correctedBg : "none"
            }`
          );
          console.log(
            `   [DEBUG AFTER HOVER OUT RESTORE] Computed FG=${afterFgRGB.join(
              ","
            )}, Computed BG=${afterBgStr}, Contrast=${finalContrast.toFixed(
              2
            )}:1`
          );
        }

        // [RECALCULATION CONTROL] - Fix stored colors if they don't meet target
        // Add ±0.25 tolerance to account for floating-point rounding differences (e.g., 7.78:1 vs 8.0:1)
        if (shouldRecalculate && finalContrast < targetContrast - 0.25) {
          console.warn(
            `   ⚠️  Restored contrast ${finalContrast.toFixed(
              2
            )}:1 < target ${targetContrast.toFixed(
              2
            )}:1, fixing stored colors...`
          );
          
          // Get current colors (may have been restored)
          const currentFgRGB = afterFgRGB;
          const currentBgRGB = hasSolidBg && expectedBgRGB ? expectedBgRGB : finalBgForContrast;
          
          // Try to fix by adjusting foreground color while preserving hue
          const originalHsl = rgbToHsl(currentFgRGB[0], currentFgRGB[1], currentFgRGB[2]);
          const [originalH, originalS, originalL] = originalHsl;
          const bgLum = relLuminance(currentBgRGB);
          const needDarker = bgLum > 0.5;
          
          // Try hue-preserving adjustment
          let fixedFgRGB = currentFgRGB;
          let fixedContrast = finalContrast;
          let foundFix = false;
          
          // Try different saturation and lightness levels while preserving hue
          for (let testS = originalS; testS >= 0 && !foundFix; testS -= 0.1) {
            const lightnessRange = needDarker 
              ? [0.05, 0.1, 0.15, 0.2, 0.25, 0.3]
              : [0.7, 0.75, 0.8, 0.85, 0.9, 0.95];
            
            for (const testL of lightnessRange) {
              const testRGB = hslToRgb(originalH, testS, testL);
              const testCr = wcagContrast(testRGB, currentBgRGB);
              
              if (testCr >= targetContrast) {
                fixedFgRGB = testRGB;
                fixedContrast = testCr;
                foundFix = true;
                break;
              }
              if (testCr > fixedContrast) {
                fixedFgRGB = testRGB;
                fixedContrast = testCr;
              }
            }
            if (foundFix) break;
          }
          
          // If hue-preserving fix found, apply it
          if (foundFix && fixedContrast >= targetContrast) {
            const fixedFgStr = `rgb(${fixedFgRGB.map((v) => Math.round(Math.max(0, Math.min(255, v)))).join(",")})`;
            el.style.setProperty("color", fixedFgStr, "important");
            
            // Update stored colors
            el.setAttribute("data-ai-normal-fg", fixedFgStr);
            if (hasSolidBg && correctedBg) {
              el.setAttribute("data-ai-normal-bg", correctedBg);
            }
            
            console.log(
              `   ✅ Fixed stored colors: ${finalContrast.toFixed(2)}:1 → ${fixedContrast.toFixed(2)}:1 (preserved hue)`
            );
            
            // Update variables for final verification
            afterFgRGB = fixedFgRGB;
            expectedFgRGB = fixedFgRGB; // Update expected to match what we set
            actualCorrectedFg = fixedFgStr; // Update for logging
            finalContrast = fixedContrast;
            fgMatch = true; // We just set it, so it should match
          } else if (fixedContrast > finalContrast) {
            // STRICT ENFORCEMENT: Only use if it meets target
            if (fixedContrast >= targetContrast) {
              const fixedFgStr = `rgb(${fixedFgRGB.map((v) => Math.round(Math.max(0, Math.min(255, v)))).join(",")})`;
              el.style.setProperty("color", fixedFgStr, "important");
              el.setAttribute("data-ai-normal-fg", fixedFgStr);
              console.log(
                `   ✅ Strict compliance achieved: ${fixedContrast.toFixed(2)}:1 >= ${targetContrast.toFixed(2)}:1`
              );
              afterFgRGB = fixedFgRGB;
              expectedFgRGB = fixedFgRGB;
              actualCorrectedFg = fixedFgStr;
              finalContrast = fixedContrast;
              fgMatch = true;
            } else {
              console.error(
                `   🚨 [HOVER OUT] FAIL: Improved contrast ${fixedContrast.toFixed(2)}:1 still below Visual Comfort Sensitivity target ${targetContrast.toFixed(2)}:1. Not applying.`
              );
            }
          } else {
            // Last resort: use optimal color (black/white)
            const optimalFg = bgLum > 0.5 ? [0, 0, 0] : [255, 255, 255];
            const optimalContrast = wcagContrast(optimalFg, currentBgRGB);
            if (optimalContrast >= targetContrast) {
              const optimalFgStr = `rgb(${optimalFg.join(",")})`;
              el.style.setProperty("color", optimalFgStr, "important");
              el.setAttribute("data-ai-normal-fg", optimalFgStr);
              console.log(
                `   ✅ [HOVER OUT] Using optimal color (black/white): ${optimalContrast.toFixed(2)}:1 >= ${targetContrast.toFixed(2)}:1 (strict compliance achieved)`
              );
              afterFgRGB = optimalFg;
              expectedFgRGB = optimalFg;
              actualCorrectedFg = optimalFgStr;
              finalContrast = optimalContrast;
              fgMatch = true;
            } else {
              console.error(
                `   🚨 [HOVER OUT] FAIL: Optimal color (black/white) ${optimalContrast.toFixed(2)}:1 cannot meet Visual Comfort Sensitivity target ${targetContrast.toFixed(2)}:1. Correction not applied.`
              );
            }
          }
        }

        // [FINAL VERIFICATION] - Visual verification
        if (fgMatch && bgMatch && finalContrast >= targetContrast) {
          console.log(
            `   ✅ Verified restored normal state visually - FG=${afterFgRGB.join(
              ","
            )}, BG=${afterBgStr}, Contrast=${finalContrast.toFixed(2)}:1`
          );
        } else {
          console.warn(
            `   ❌ Hover restoration failed visually - FG=${afterFgRGB.join(
              ","
            )} (expected: ${correctedFg}), BG=${afterBgStr} (expected: ${
              hasSolidBg ? correctedBg : "none"
            }), Contrast=${finalContrast.toFixed(2)}:1`
          );
        }
      };

      // Store handlers for cleanup
      el._aiHoverInExtended = hoverIn;
      el._aiHoverOutExtended = hoverOut;

      // Attach event listeners
      el.addEventListener("mouseenter", hoverIn);
      el.addEventListener("mouseleave", hoverOut);

      // Mark as processed (both property and data attribute for persistence across DOM updates)
      el._aiHoverLogicApplied = true;
      el.setAttribute("data-hover-bound", "true");

      console.log(
        `   ✅ Applied extended hover logic to ${
          el.tagName
        } - FG: ${fg} → hover: ${hoverFg}, BG: ${
          hasSolidBg ? bg + " → hover: " + hoverBg : "none"
        }`
      );
    } catch (err) {
      console.warn(`   ⚠️  Error applying hover logic to ${el.tagName}:`, err);
    }
  });
}

// Initialize hover correction for all interactive elements
function initHoverCorrection(targetContrast = null) {
  // Use global target if not provided (respects comfort scale)
  if (targetContrast === null) {
    targetContrast = currentTargetContrast || 8.0;
  }
  console.log(
    `\n🎯 Initializing extended hover correction (target: ${targetContrast.toFixed(
      2
    )}:1)...`
  );

  // Select all interactive elements: buttons, links, menu items, nav/footer links
  // Exclude elements already processed (data-hover-bound="true")
  const allTargets = document.querySelectorAll(
    'button:not([data-hover-bound="true"]), a:not([data-hover-bound="true"]), [role="button"]:not([data-hover-bound="true"]), [tabindex]:not([data-hover-bound="true"]), .menu-item:not([data-hover-bound="true"]), nav a:not([data-hover-bound="true"]), footer a:not([data-hover-bound="true"]), .nav-links a:not([data-hover-bound="true"]), .footer-column a:not([data-hover-bound="true"]), .tag:not([data-hover-bound="true"]), .btn-primary:not([data-hover-bound="true"]), .btn-secondary:not([data-hover-bound="true"]), .cta-button:not([data-hover-bound="true"])'
  );

  console.log(
    `   📊 Found ${allTargets.length} new interactive elements for hover correction`
  );

  applyHoverLogic(allTargets, targetContrast);

  console.log(`   ✅ Extended hover correction complete`);

  // Start observing for new dynamic elements if not already observing
  if (!window._aiHoverObserver) {
    startHoverObserver(targetContrast);
  }
}

// Lightweight MutationObserver for dynamic DOM updates (hover logic only)
let hoverObserver = null;
function startHoverObserver(targetContrast = null) {
  // Use global target if not provided (respects comfort scale)
  if (targetContrast === null) {
    targetContrast = currentTargetContrast || 8.0;
  }
  // Disconnect existing observer if any
  if (hoverObserver) {
    hoverObserver.disconnect();
    hoverObserver = null;
  }

  // Debounce timer to batch multiple DOM changes
  let debounceTimer = null;

  hoverObserver = new MutationObserver((mutations) => {
    let hasNewInteractiveElements = false;

    for (const mutation of mutations) {
      if (mutation.type === "childList" && mutation.addedNodes.length > 0) {
        // Check if any added nodes are interactive elements that need hover logic
        for (const node of mutation.addedNodes) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            // Check if the node itself is an interactive element
            const isInteractive =
              node.matches &&
              node.matches(
                'button, a, [role="button"], [tabindex], .menu-item, nav a, footer a, .nav-links a, .footer-column a, .tag, .btn-primary, .btn-secondary, .cta-button'
              ) &&
              !node.getAttribute("data-hover-bound");

            // Check if the node contains interactive elements
            const hasInteractiveChildren =
              node.querySelectorAll &&
              node.querySelectorAll(
                'button:not([data-hover-bound="true"]), a:not([data-hover-bound="true"]), [role="button"]:not([data-hover-bound="true"]), [tabindex]:not([data-hover-bound="true"]), .menu-item:not([data-hover-bound="true"]), nav a:not([data-hover-bound="true"]), footer a:not([data-hover-bound="true"]), .nav-links a:not([data-hover-bound="true"]), .footer-column a:not([data-hover-bound="true"]), .tag:not([data-hover-bound="true"]), .btn-primary:not([data-hover-bound="true"]), .btn-secondary:not([data-hover-bound="true"]), .cta-button:not([data-hover-bound="true"])'
              ).length > 0;

            if (isInteractive || hasInteractiveChildren) {
              hasNewInteractiveElements = true;
              break;
            }
          }
        }
      }
    }

    // Debounce: wait for DOM to settle before applying hover logic
    if (hasNewInteractiveElements) {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
      }

      debounceTimer = setTimeout(() => {
        console.log(
          `   🔄 New interactive elements detected, applying hover logic...`
        );

        // Find and process only new interactive elements
        const newTargets = document.querySelectorAll(
          'button:not([data-hover-bound="true"]), a:not([data-hover-bound="true"]), [role="button"]:not([data-hover-bound="true"]), [tabindex]:not([data-hover-bound="true"]), .menu-item:not([data-hover-bound="true"]), nav a:not([data-hover-bound="true"]), footer a:not([data-hover-bound="true"]), .nav-links a:not([data-hover-bound="true"]), .footer-column a:not([data-hover-bound="true"]), .tag:not([data-hover-bound="true"]), .btn-primary:not([data-hover-bound="true"]), .btn-secondary:not([data-hover-bound="true"]), .cta-button:not([data-hover-bound="true"])'
        );

        if (newTargets.length > 0) {
          console.log(
            `   📊 Found ${newTargets.length} new interactive elements`
          );
          applyHoverLogic(newTargets, targetContrast);
        }
      }, 300); // 300ms debounce for performance
    }
  });

  // Observe the entire document for new interactive elements
  try {
    hoverObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });
    window._aiHoverObserver = hoverObserver;
    console.log(`   👁️  Hover observer started for dynamic content`);
  } catch (err) {
    console.warn(`   ⚠️  Failed to start hover observer:`, err);
  }
}

// Cleanup function to stop hover observer
function stopHoverObserver() {
  if (hoverObserver) {
    hoverObserver.disconnect();
    hoverObserver = null;
    window._aiHoverObserver = null;
    console.log(`   🛑 Hover observer stopped`);
  }
}

// Visual notification system

function showNotification(result, autoCorrect) {
  const existing = document.getElementById("ai-contrast-notification");
  if (existing) existing.remove();

  const { flagged, corrected, total, apiAvailable } = result;

  let message = "";
  let icon = "";
  let bgColor = "";

  if (flagged === 0) {
    message = `✅ All ${total} text elements meet the comfort threshold!`;
    icon = "✅";
    bgColor = "#10b981";
  } else if (autoCorrect) {
    message = `✨ AI corrected ${corrected} of ${flagged} low-contrast elements`;
    icon = "✨";
    bgColor = "#3b82f6";
  } else {
    message = `⚠️ Found ${flagged} low-contrast elements (highlighted in red)`;
    icon = "⚠️";
    bgColor = "#ef4444";
  }

  if (!apiAvailable) {
    message += " (WCAG-only mode)";
  }

  const notification = document.createElement("div");
  notification.id = "ai-contrast-notification";
  notification.innerHTML = `
    <div style="
      position: fixed;
      bottom: 20px;
      right: 20px;
      background: ${bgColor};
      color: white;
      padding: 16px 24px;
      border-radius: 12px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
      z-index: 2147483647;
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 14px;
      font-weight: 500;
      max-width: 400px;
      animation: slideInBottom 0.3s ease-out;
    ">
      <div style="display: flex; align-items: center; gap: 12px;">
        <span style="font-size: 24px;">${icon}</span>
        <div>${message}</div>
        <button onclick="this.closest('#ai-contrast-notification').remove()" style="
          margin-left: auto;
          background: rgba(255,255,255,0.2);
          border: none;
          color: white;
          width: 24px;
          height: 24px;
          border-radius: 50%;
          cursor: pointer;
          font-size: 16px;
          line-height: 1;
        ">×</button>
      </div>
    </div>
  `;

  const style = document.createElement("style");
  style.textContent = `
    @keyframes slideInBottom {
      from {
        transform: translateY(100px);
        opacity: 0;
      }
      to {
        transform: translateY(0);
        opacity: 1;
      }
    }
  `;
  notification.appendChild(style);

  document.body.appendChild(notification);

  setTimeout(() => {
    if (notification.parentElement) {
      notification.style.transition = "opacity 0.3s ease-out";
      notification.style.opacity = "0";
      setTimeout(() => notification.remove(), 300);
    }
  }, 5000);
}

// Mutation observer for dynamic content

let mutationObserver = null;
let autoCorrectMode = false;
let currentComfortScale = 0.9;
let currentTargetContrast = 8.0; // Store current target contrast from comfort scale

function startObservingDynamicContent() {
  // DISABLED: All corrections happen in one pass on page load
  // Dynamic content observation is disabled per user request
  // This prevents multiple correction passes and delayed corrections
  if (mutationObserver) {
    mutationObserver.disconnect();
    mutationObserver = null;
  }

  // Do not create or start mutation observer
  // All corrections are done in the initial scan
  return;

  /* DISABLED CODE - Kept for reference but not executed
  mutationObserver = new MutationObserver((mutations) => {
    let hasNewElements = false;
    
    for (const mutation of mutations) {
      if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
        let isOurNotification = false;
        for (const node of mutation.addedNodes) {
          if (node.id === 'ai-contrast-notification' || 
              (node.nodeType === Node.ELEMENT_NODE && node.querySelector('#ai-contrast-notification'))) {
            isOurNotification = true;
            break;
          }
        }
        
        if (!isOurNotification) {
          hasNewElements = true;
          break;
        }
      }
    }
    
    if (hasNewElements && autoCorrectMode) {
      if (window.__rescanTimeout) {
        clearTimeout(window.__rescanTimeout);
      }
      window.__rescanTimeout = setTimeout(() => {
        console.log("🔄 New content detected, rescanning...");
        scanWithAI(currentComfortScale, autoCorrectMode);
      }, 500);
    }
  });
  
  mutationObserver.observe(document.body, {
    childList: true,
    subtree: true
  });
  */
}

function stopObservingDynamicContent() {
  if (mutationObserver) {
    mutationObserver.disconnect();
    mutationObserver = null;
  }
  if (window.__rescanTimeout) {
    clearTimeout(window.__rescanTimeout);
  }
}

// Reset functionality

function resetAllChanges() {
  // Reset flagged elements (when auto-correct is disabled)
  document.querySelectorAll("[data-ai-contrast-flagged]").forEach((el) => {
    // Restore original outline if it was backed up
    if (el.hasAttribute("data-ai-original-outline")) {
      const originalOutline = el.getAttribute("data-ai-original-outline");
      if (originalOutline && originalOutline !== "none") {
        el.style.outline = originalOutline;
      } else {
        el.style.removeProperty("outline");
      }
      el.style.removeProperty("outline-offset");
      el.removeAttribute("data-ai-original-outline");
    } else {
      // Remove outline if no backup exists
      el.style.removeProperty("outline");
      el.style.removeProperty("outline-offset");
    }
    el.removeAttribute("data-ai-contrast-flagged");
    el.removeAttribute("data-ai-contrast-ratio");
    el.removeAttribute("title");
  });

  document.querySelectorAll("[data-ai-contrast-fixed]").forEach((el) => {
    // Remove hover event listeners if they exist (original fixButtonHoverState)
    if (el._aiHoverIn) {
      el.removeEventListener("mouseenter", el._aiHoverIn);
      el.removeEventListener("mouseleave", el._aiHoverOut);
      delete el._aiHoverIn;
      delete el._aiHoverOut;
    }

    // Remove extended hover event listeners if they exist
    if (el._aiHoverInExtended) {
      el.removeEventListener("mouseenter", el._aiHoverInExtended);
      el.removeEventListener("mouseleave", el._aiHoverOutExtended);
      delete el._aiHoverInExtended;
      delete el._aiHoverOutExtended;
      delete el._aiHoverLogicApplied;
    }

    // CRITICAL: Restore original inline styles before removing properties
    // This ensures elements return to their exact original state
    const originalInlineColor = el.getAttribute(
      "data-ai-original-inline-color"
    );
    const originalInlineBg = el.getAttribute("data-ai-original-inline-bg");

    // Remove the extension's styles first (this removes !important styles)
    // Use removeProperty to clear both the value and !important flag
    el.style.removeProperty("color");
    el.style.removeProperty("background-color");

    // Force a reflow to ensure styles are removed
    void el.offsetHeight;

    // Restore original inline styles if they existed
    // Only restore if the attribute exists and has a non-empty value
    if (originalInlineColor !== null && originalInlineColor !== "") {
      el.style.color = originalInlineColor;
      console.log(
        `   🔄 Restored original inline color: ${originalInlineColor}`
      );
    } else {
      console.log(
        `   🔄 No original inline color to restore (element had no inline color before)`
      );
    }

    if (originalInlineBg !== null && originalInlineBg !== "") {
      el.style.backgroundColor = originalInlineBg;
      console.log(
        `   🔄 Restored original inline background: ${originalInlineBg}`
      );
    } else {
      console.log(
        `   🔄 No original inline background to restore (element had no inline background before)`
      );
    }

    // RESTORE ORIGINAL LAYOUT STYLES (preserve layout integrity)
    const originalDisplay = el.getAttribute("data-ai-original-display");
    const originalPadding = el.getAttribute("data-ai-original-padding");
    const originalBorder = el.getAttribute("data-ai-original-border");
    const originalTransition = el.getAttribute("data-ai-original-transition");

    // Restore display
    if (originalDisplay !== null && originalDisplay !== "") {
      el.style.display = originalDisplay;
      console.log(`   🔄 Restored original display: ${originalDisplay}`);
    } else {
      el.style.removeProperty("display");
    }

    // Restore padding
    if (originalPadding !== null && originalPadding !== "") {
      el.style.padding = originalPadding;
      console.log(`   🔄 Restored original padding: ${originalPadding}`);
    } else {
      el.style.removeProperty("padding");
    }

    // Restore border
    if (originalBorder !== null && originalBorder !== "") {
      el.style.border = originalBorder;
      console.log(`   🔄 Restored original border: ${originalBorder}`);
    } else {
      el.style.removeProperty("border");
    }

    // Restore transition
    if (originalTransition !== null && originalTransition !== "") {
      el.style.transition = originalTransition;
      console.log(`   🔄 Restored original transition: ${originalTransition}`);
    } else {
      el.style.removeProperty("transition");
    }

    // Remove other overlay-related style properties
    el.style.removeProperty("border-radius");
    el.style.removeProperty("box-decoration-break");
    el.style.removeProperty("-webkit-box-decoration-break");
    el.style.removeProperty("border-color");

    // Remove all data attributes (including backup attributes)
    el.removeAttribute("data-ai-contrast-fixed");
    el.removeAttribute("data-text-over-image");
    el.removeAttribute("data-fix-type");
    el.removeAttribute("data-original-contrast");
    el.removeAttribute("data-new-contrast");
    el.removeAttribute("data-ai-hover-bg");
    el.removeAttribute("data-ai-hover-fg");
    el.removeAttribute("data-ai-normal-bg");
    el.removeAttribute("data-ai-normal-fg");
    el.removeAttribute("data-corrected-fg");
    el.removeAttribute("data-corrected-bg");
    el.removeAttribute("data-hover-fg");
    el.removeAttribute("data-hover-bg");
    el.removeAttribute("data-hover-bound");
    el.removeAttribute("data-ai-original-inline-color");
    el.removeAttribute("data-ai-original-inline-bg");
    el.removeAttribute("data-ai-has-border");
    el.removeAttribute("data-ai-original-border-width");
    el.removeAttribute("data-ai-original-border-style");
    el.removeAttribute("data-ai-original-border-color");
    el.removeAttribute("data-ai-hover-class");
    el.removeAttribute("data-ai-effective-bg");
    el.removeAttribute("data-ai-contrast-flagged");
    el.removeAttribute("data-ai-contrast-ratio");
    
    // Restore original outline if it was backed up
    if (el.hasAttribute("data-ai-original-outline")) {
      const originalOutline = el.getAttribute("data-ai-original-outline");
      if (originalOutline && originalOutline !== "none") {
        el.style.outline = originalOutline;
      } else {
        el.style.removeProperty("outline");
      }
      el.style.removeProperty("outline-offset");
      el.removeAttribute("data-ai-original-outline");
    } else {
      // Remove outline if no backup exists
      el.style.removeProperty("outline");
      el.style.removeProperty("outline-offset");
    }

    // Remove cached layout style attributes
    el.removeAttribute("data-ai-original-display");
    el.removeAttribute("data-ai-original-padding");
    el.removeAttribute("data-ai-original-border");
    el.removeAttribute("data-ai-original-transition");
    el.removeAttribute("data-ai-added-padding");

    el.removeAttribute("title");

    // Remove hover classes
    const classes = Array.from(el.classList);
    classes.forEach((cls) => {
      if (cls.startsWith("ai-btn-hover-")) {
        el.classList.remove(cls);
      }
    });
  });

  const buttonHoverStyle = document.getElementById("ai-button-hover-fixes");
  if (buttonHoverStyle) {
    buttonHoverStyle.remove();
    buttonHoverSheet = null;
    buttonHoverCounter = 0;
  }

  // Stop hover observer if running
  stopHoverObserver();

  document.querySelectorAll("[data-has-bg-image]").forEach((el) => {
    el.removeAttribute("data-has-bg-image");
  });

  scannedElements = new WeakSet();

  const notification = document.getElementById("ai-contrast-notification");
  if (notification) notification.remove();

  stopObservingDynamicContent();

  console.log("🔄 All changes reset");
}

// Chrome extension message listener

if (!window.__aiContrastBound) {
  window.__aiContrastBound = true;

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    console.log("📨 Received message:", message);

    if (message.ping) {
      sendResponse({ pong: true });
      return true; // Return true to indicate we're sending a response
    }

    if (message.action === "runScan") {
      resetAllChanges();

      currentComfortScale = message.comfortScale || 0.9;
      autoCorrectMode = message.autoCorrect || false;

      scanWithAI(currentComfortScale, autoCorrectMode)
        .then((result) => {
          sendResponse({ ok: true, result });
        })
        .catch((error) => {
          sendResponse({ ok: false, error: error.message });
        });

      return true;
    }

    if (message.action === "reset") {
      resetAllChanges();
      sendResponse({ ok: true });
      return false;
    }

    if (message.action === "feedback") {
      const feedbackType = message.type; // "comfortable", "hardToRead", or "export"
      console.log(`📝 User feedback received: ${feedbackType}`);

      if (feedbackType === "export") {
        // Export feedback log
        if (!window.__aiFeedbackLog || window.__aiFeedbackLog.length === 0) {
          sendResponse({ ok: true, message: "No feedback to export", data: [] });
          return false;
        }
        
        const feedbackData = {
          feedback: window.__aiFeedbackLog,
          exportedAt: Date.now(),
          url: window.location.href
        };
        
        console.log(`📤 Exporting ${window.__aiFeedbackLog.length} feedback entries`);
        // In a real implementation, you might send this to a server or download it
        sendResponse({ ok: true, message: "Feedback exported", data: feedbackData });
        return false;
      }

      // Store feedback for potential future use (e.g., model retraining)
      if (!window.__aiFeedbackLog) {
        window.__aiFeedbackLog = [];
      }

      window.__aiFeedbackLog.push({
        type: feedbackType,
        timestamp: Date.now(),
        url: window.location.href,
      });

      console.log(
        `✅ Feedback logged: ${feedbackType} (Total feedback entries: ${window.__aiFeedbackLog.length})`
      );
      sendResponse({ ok: true, message: `Feedback logged: ${feedbackType}` });
      return false;
    }

    return false;
  });

  console.log("✅ AI Contrast Assistant content script loaded and ready");
}
