import type { StudioLocale } from '@/lib/byo-ai';

export interface StudioTranslations {
  app: {
    brand: string;
    offlineBadge: string;
    offlineTooltip: string;
    characterLab: string;
    gameArtLab: string;
    uploadImage: string;
    loadDemoCase: string;
    undo: string;
    redo: string;
    gray18Toggle: string;
    gray18Active: string;
    darkMatte: string;
    tierL1: string;
    tierL2: string;
    tierL3: string;
    streamerMode: string;
    packStudio: string;
    byoAi: string;
    exportHub: string;
    zenModeExit: string;
    resetGrading: string;
  };
  cases: {
    title: string;
    'case-merged-hair-collar': string;
    'case-neon-accessory-hijack': string;
    'case-muddy-greyscale-shadow': string;
    'case-sprite-background-melt': string;
  };
  canvas: {
    dropHint: string;
    dropSubhint: string;
    uploadBg: string;
    uploadFg: string;
    dragSpriteHint: string;
    spriteScale: string;
    resetSprite: string;
    splitBefore: string;
    splitAfter: string;
    splitOff: string;
    splitVertical: string;
    splitHorizontal: string;
    splitDiagonal: string;
    flashOriginal: string;
    zoomFit: string;
    balanceBarTitle: string;
    balanceMain: string;
    balanceSec: string;
    balanceAcc: string;
    balance5050Warn: string;
    silhouetteHud: string;
    silhouetteDeltaL: string;
    silhouetteMelt: string;
    silhouetteCvd: string;
    statusClear: string;
    statusWarn: string;
    statusMelt: string;
    miniCvd: string;
    miniSquint: string;
    quickMenuTitle: string;
    qmSquint: string;
    qmValue3: string;
    qmSaliency: string;
    qmSplit: string;
    qmGray18: string;
    qmResetView: string;
    overlayNormal: string;
    overlayValue3: string;
    overlayValue5: string;
    overlayContour: string;
    overlaySaliency: string;
    overlaySquint: string;
    proofingNone: string;
    proofingProtan: string;
    proofingDeutan: string;
    proofingTritan: string;
    proofingTn65: string;
    proofingSunlight: string;
    pinAhaHint: string;
    analyzing: string;
  };
  inspector: {
    collapse: string;
    expand: string;
    tabCheckup: string;
    tabTune: string;
    tabSubView: string;
    stylePack: string;
    applyStyleTint: string;
    opticalSummary: string;
    noIssuesTitle: string;
    noIssuesDesc: string;
    measured: string;
    targetRange: string;
    applyFix: string;
    pinCount: string;
    l1Section: string;
    l1SeparateContour: string;
    l1CalmChroma: string;
    l1ShadowTemp: string;
    l2GlobalSection: string;
    deltaL: string;
    deltaC: string;
    deltaH: string;
    contrast: string;
    shadowLift: string;
    highlightPull: string;
    segmentationSection: string;
    toolNone: string;
    toolEyedropper: string;
    toolWand: string;
    toolBrush: string;
    toolEraser: string;
    softPickActive: string;
    softPickHint: string;
    clearSoftPick: string;
    wandTolerance: string;
    brushRadius: string;
    brushHardness: string;
    importPsd: string;
    psdLayersTitle: string;
    addRegion: string;
    lockRegion: string;
    unlockRegion: string;
    activeRegionGrade: string;
    gamutSection: string;
    gamutEnable: string;
    gamutSnap: string;
    gamutBlinkOutliers: string;
    gamutDragHint: string;
    gamutPresetComp: string;
    gamutPresetAnalog: string;
    gamutPresetTriad: string;
    gamutPresetSplit: string;
    gamutPresetAtmos: string;
    solid3dTitle: string;
    solid3dMode2d: string;
    solid3dMode3d: string;
    solid3dOrbitPause: string;
    solid3dOrbitPlay: string;
    solid3dResetCamera: string;
    solid3dDragHint: string;
    solid3dReadoutHull: string;
    solid3dReadoutCloud: string;
    solid3dReadoutGamut: string;
    l3LightingSection: string;
    threeWayStrength: string;
    shadowTint: string;
    midTint: string;
    highlightTint: string;
    shadowHueShift: string;
    quickExports: string;
    subViewTitle: string;
    subViewUpload: string;
    subViewSample: string;
    subViewEmpty: string;
    subViewSwatches: string;
    subViewValueRange: string;
    subViewCopied: string;
  };
  filmstrip: {
    variantsTitle: string;
    captureVariant: string;
    forkVariant: string;
    matrixCompare: string;
    blindTournament: string;
    shiftSelectHint: string;
    moodKeysTitle: string;
    moodIntensity: string;
    moodClear: string;
    factionsTitle: string;
    factionApply: string;
    shortcutBar: string;
  };
  matrix: {
    title: string;
    subtitle: string;
    selectActive: string;
    fork: string;
    close: string;
    emptyHint: string;
  };
  tournament: {
    title: string;
    subtitle: string;
    roundLabel: string;
    matchLabel: string;
    voteThis: string;
    blindNotice: string;
    resultsTitle: string;
    exportOfflineHtml: string;
    restart: string;
    applyWinner: string;
    close: string;
    needTwo: string;
  };
  exportHub: {
    title: string;
    tabSwatches: string;
    tabSwapLut: string;
    tab3dLut: string;
    tabTriageCard: string;
    swatchesDesc: string;
    downloadAse: string;
    downloadAco: string;
    downloadGpl: string;
    downloadGodotTres: string;
    downloadCss: string;
    downloadTokensJson: string;
    swapSourceVariants: string;
    swapSourceFaction: string;
    swapPreviewTitle: string;
    downloadSwapPng: string;
    downloadSwapMeta: string;
    downloadGodotShader: string;
    downloadUnityShader: string;
    copyCode: string;
    copied: string;
    indexedRemapTitle: string;
    indexedRemapBtn: string;
    lut3dSourceLive: string;
    lut3dSourceMood: string;
    downloadCube: string;
    downloadGodotStrip: string;
    downloadUnityStrip: string;
    unityGreenFlipBadge: string;
    triageCardDesc: string;
    aspect916: string;
    aspect169: string;
    cardTitleLabel: string;
    authorHandleLabel: string;
    renderPreview: string;
    downloadCardPng: string;
    exportGradedPng: string;
    close: string;
  };
  packStudio: {
    title: string;
    subtitle: string;
    cloneFrom: string;
    packId: string;
    packName: string;
    packDesc: string;
    authorName: string;
    mode: string;
    thresholdsTitle: string;
    validBadge: string;
    invalidBadge: string;
    applyLive: string;
    saveLocal: string;
    copyJson: string;
    downloadJson: string;
    savedNotice: string;
    close: string;
  };
  byoAi: {
    title: string;
    privacyBadge: string;
    privacyDesc: string;
    inspectPayload: string;
    hidePayload: string;
    provider: string;
    providerOffline: string;
    providerOpenai: string;
    providerGemini: string;
    providerClaude: string;
    providerOllama: string;
    model: string;
    baseUrl: string;
    apiKey: string;
    rememberKey: string;
    rememberKeyHint: string;
    runCritique: string;
    running: string;
    summaryTitle: string;
    actionsTitle: string;
    noReportYet: string;
    close: string;
  };
  streamer: {
    badge: string;
    privacyMask: string;
    stepLabel: string;
    captureStep: string;
    playStep: string;
    clearSteps: string;
    activeControl: string;
    idleHint: string;
  };
}

export const TRANSLATIONS: Record<StudioLocale, StudioTranslations> = {
  en: {
    app: {
      brand: 'ChromaLint',
      offlineBadge: '100% Local',
      offlineTooltip: '100% Local · Zero Upload — All OKLab analysis & WebGL2 grading stay on-device.',
      characterLab: 'Character Lab',
      gameArtLab: 'Game Art Lab',
      uploadImage: 'Open / PSD',
      loadDemoCase: 'Demo Cases',
      undo: 'Undo',
      redo: 'Redo',
      gray18Toggle: '18% Gray',
      gray18Active: '18% Audit Gray (#808080)',
      darkMatte: 'Studio Matte (#3A3A3A)',
      tierL1: 'L1 Triage',
      tierL2: 'L2 Designer',
      tierL3: 'L3 TA',
      streamerMode: 'Streamer',
      packStudio: 'Pack Studio',
      byoAi: 'AI Coach',
      exportHub: 'Export Hub',
      zenModeExit: 'Exit Zen (Tab)',
      resetGrading: 'Reset',
    },
    cases: {
      title: '10-Second Triage Cases',
      'case-merged-hair-collar': 'Merged Hair & Collar (Value Merge)',
      'case-neon-accessory-hijack': 'Neon Accessory Hijack (Chroma Focus)',
      'case-muddy-greyscale-shadow': 'Muddy Greyscale Shadow (Dead Shadows)',
      'case-sprite-background-melt': 'Sprite–Background Melt (Game Art)',
    },
    canvas: {
      dropHint: 'Drop PNG / JPG / WebP / PSD or press Ctrl+V',
      dropSubhint: 'Zero upload — decoded locally in your browser',
      uploadBg: 'Load BG',
      uploadFg: 'Load Sprite',
      dragSpriteHint: 'Drag sprite across bright, shadow & noisy zones to inspect live separation',
      spriteScale: 'Sprite Scale',
      resetSprite: 'Reset Pos',
      splitBefore: 'BEFORE',
      splitAfter: 'AFTER',
      splitOff: 'Split Off',
      splitVertical: 'Vertical Split',
      splitHorizontal: 'Horizontal Split',
      splitDiagonal: 'Diagonal Split',
      flashOriginal: 'ORIGINAL (\\)',
      zoomFit: 'Fit',
      balanceBarTitle: '60-30-10 Balance',
      balanceMain: 'Main',
      balanceSec: 'Sec',
      balanceAcc: 'Accent',
      balance5050Warn: '50/50 split risk — clarify dominant mass',
      silhouetteHud: 'Silhouette Separation',
      silhouetteDeltaL: 'ΔL',
      silhouetteMelt: 'Melt',
      silhouetteCvd: 'Worst CVD ΔE',
      statusClear: 'Clear',
      statusWarn: 'Caution',
      statusMelt: 'Melting',
      miniCvd: 'CVD Check',
      miniSquint: '15% Squint',
      quickMenuTitle: 'QuickMenu',
      qmSquint: 'Squint',
      qmValue3: '3-Value',
      qmSaliency: 'Saliency',
      qmSplit: 'Split Wiper',
      qmGray18: '18% Gray',
      qmResetView: 'Reset View',
      overlayNormal: 'Normal',
      overlayValue3: '3-Value',
      overlayValue5: '5-Value',
      overlayContour: 'Contour Merge',
      overlaySaliency: 'Saliency (H)',
      overlaySquint: 'Squint (S)',
      proofingNone: 'Proof: sRGB',
      proofingProtan: 'Protanopia',
      proofingDeutan: 'Deuteranopia',
      proofingTritan: 'Tritanopia',
      proofingTn65: '65% sRGB TN',
      proofingSunlight: 'Outdoor Sun',
      pinAhaHint: 'Click a pulsing pin to focus its 1-slider optical prescription',
      analyzing: 'Analyzing OKLab…',
    },
    inspector: {
      collapse: 'Collapse Inspector',
      expand: 'Open Inspector',
      tabCheckup: 'Checkup',
      tabTune: 'Tune',
      tabSubView: 'Sub-View',
      stylePack: 'Style Reference Pack',
      applyStyleTint: 'Apply Pack 3-Way Tint',
      opticalSummary: 'Optical Readings vs Style Target',
      noIssuesTitle: 'Within Style Optical Range',
      noIssuesDesc: 'Measured value grouping, chroma focus, and shadows align with the active style reference.',
      measured: 'Measured',
      targetRange: 'Target',
      applyFix: 'Apply Prescription',
      pinCount: 'pins',
      l1Section: 'L1 Natural-Language Triage',
      l1SeparateContour: 'Separate Contour Value',
      l1CalmChroma: 'Calm Distracting Chroma',
      l1ShadowTemp: 'Cool / Warm Shadow Shift',
      l2GlobalSection: 'L2 OKLCH Perceptual Grade',
      deltaL: 'Lightness ΔL',
      deltaC: 'Chroma ΔC',
      deltaH: 'Hue Δh (°)',
      contrast: 'Value Contrast',
      shadowLift: 'Shadow Lift',
      highlightPull: 'Highlight Pull',
      segmentationSection: 'Local Mask & Segmentation',
      toolNone: 'Pan / View',
      toolEyedropper: 'L1 Soft Pick',
      toolWand: 'L2 Wand',
      toolBrush: 'L2 Brush',
      toolEraser: 'Eraser',
      softPickActive: 'Soft OKLab Seed Active',
      softPickHint: 'Click artwork to pick an anisotropic OKLab color region.',
      clearSoftPick: 'Clear Seed',
      wandTolerance: 'Wand Tolerance ΔE',
      brushRadius: 'Brush Radius (px)',
      brushHardness: 'Brush Hardness',
      importPsd: 'Import .PSD Layers',
      psdLayersTitle: 'Mask Regions (1–16)',
      addRegion: '+ New Region',
      lockRegion: 'Lock',
      unlockRegion: 'Unlock',
      activeRegionGrade: 'Region Local Grade',
      gamutSection: 'Gamut Mask Wheel Lens',
      gamutEnable: 'Enable Gamut Mask',
      gamutSnap: 'Soft-Snap Strength',
      gamutBlinkOutliers: 'Blink Out-of-Gamut',
      gamutDragHint: 'Drag polygon vertices to sculpt allowed OKLab chroma',
      gamutPresetComp: 'Comp',
      gamutPresetAnalog: 'Analog',
      gamutPresetTriad: 'Triad',
      gamutPresetSplit: 'Split',
      gamutPresetAtmos: 'Atmos',
      solid3dTitle: '3D OKLab Gamut Solid',
      solid3dMode2d: '2D Gamut Mask',
      solid3dMode3d: '3D OKLab Solid',
      solid3dOrbitPause: 'Pause auto-orbit',
      solid3dOrbitPlay: 'Resume auto-orbit',
      solid3dResetCamera: 'Reset camera angle',
      solid3dDragHint: 'Drag to orbit 3D',
      solid3dReadoutHull: 'sRGB Hull',
      solid3dReadoutCloud: 'px cloud',
      solid3dReadoutGamut: 'Gamut',
      l3LightingSection: 'L3 3-Way Environmental Lighting',
      threeWayStrength: 'Lighting Blend',
      shadowTint: 'Shadow Tint (a / b)',
      midTint: 'Midtone Tint (a / b)',
      highlightTint: 'Highlight Tint (a / b)',
      shadowHueShift: 'Shadow Hue-Shift (°)',
      quickExports: 'TA Quick Exports',
      subViewTitle: 'Reference Sub-View',
      subViewUpload: 'Load Ref Image',
      subViewSample: 'Use Current Artwork',
      subViewEmpty: 'Load a mood reference image to inspect its 6 dominant OKLCH swatches and value range.',
      subViewSwatches: 'Extracted Mood Swatches',
      subViewValueRange: 'Reference Value Span (L)',
      subViewCopied: 'Copied',
    },
    filmstrip: {
      variantsTitle: 'Variants (A–H)',
      captureVariant: '+ Snapshot',
      forkVariant: 'Fork',
      matrixCompare: 'Matrix (M)',
      blindTournament: 'Blind A/B',
      shiftSelectHint: 'Shift+Click to select for Matrix',
      moodKeysTitle: '6 Mood Keys',
      moodIntensity: 'Intensity',
      moodClear: 'Neutral',
      factionsTitle: 'Faction Packs',
      factionApply: 'Swap LUT',
      shortcutBar:
        'Space Pan · V Drag Sprite · \\ Original · C Split · S Squint · G Value · H Saliency · 1-8 Variants · M Matrix · Tab Zen',
    },
    matrix: {
      title: 'Variant Matrix Compare',
      subtitle: 'Compare A–H color directions side-by-side under neutral studio gray.',
      selectActive: 'Activate',
      fork: 'Fork',
      close: 'Close',
      emptyHint: 'Capture at least 2 variants in the bottom strip to compare.',
    },
    tournament: {
      title: 'Blind A/B Color Tournament',
      subtitle: 'Names and parameters are hidden during voting to eliminate anchoring bias.',
      roundLabel: 'Round',
      matchLabel: 'Match',
      voteThis: 'Choose This Direction',
      blindNotice: 'Labels & OKLCH deltas concealed until bracket concludes',
      resultsTitle: 'Final Ranking (Labels Revealed)',
      exportOfflineHtml: 'Export Offline Voting HTML',
      restart: 'New Bracket',
      applyWinner: 'Apply Winner',
      close: 'Close',
      needTwo: 'Create at least 2 variants (or switch to Game Art Lab for 6 Mood Keys) to run a blind tournament.',
    },
    exportHub: {
      title: 'Export Hub',
      tabSwatches: 'Swatches & Tokens',
      tabSwapLut: '1D Swap LUT & Shaders',
      tab3dLut: '3D Atmospheric LUT',
      tabTriageCard: 'Color Triage Card',
      swatchesDesc: 'Export perceptual palette swatches from the current optical report to DCC tools, engines, and design systems.',
      downloadAse: 'Adobe .ASE',
      downloadAco: 'Photoshop .ACO',
      downloadGpl: 'GIMP / Aseprite .GPL',
      downloadGodotTres: 'Godot .TRES',
      downloadCss: 'CSS Variables',
      downloadTokensJson: 'Design Tokens JSON',
      swapSourceVariants: 'Active Variants / Report',
      swapSourceFaction: 'Faction Pack',
      swapPreviewTitle: 'N×M 1D Palette Swap LUT Texture',
      downloadSwapPng: 'Download LUT .PNG',
      downloadSwapMeta: 'Download .meta.json',
      downloadGodotShader: 'Godot 4 .gdshader',
      downloadUnityShader: 'Unity URP .shader',
      copyCode: 'Copy Shader',
      copied: 'Copied!',
      indexedRemapTitle: 'Indexed Pixel-Art Remap (PNG + JSON)',
      indexedRemapBtn: 'Export Indexed Remap',
      lut3dSourceLive: 'Current Live Grade',
      lut3dSourceMood: 'Mood Key Preset',
      downloadCube: '33-pt .CUBE LUT',
      downloadGodotStrip: 'Godot 4 Strip PNG',
      downloadUnityStrip: 'Unity URP Strip PNG',
      unityGreenFlipBadge: 'Auto Green-Axis Flip (Unity URP Top-Origin Y Compatible)',
      triageCardDesc: 'Generate clean Before/After diagnostic cards with optical stamps and 60-30-10 balance bars.',
      aspect916: '9:16 Vertical (Mobile / Bilibili / XHS)',
      aspect169: '16:9 Widescreen (Desktop / YouTube)',
      cardTitleLabel: 'Card Title',
      authorHandleLabel: 'Artist Handle (optional)',
      renderPreview: 'Render Preview',
      downloadCardPng: 'Download Card PNG',
      exportGradedPng: 'Export Graded Artwork PNG',
      close: 'Close',
    },
    packStudio: {
      title: 'Visual Pack Studio',
      subtitle: 'Author, validate, and apply custom Style Rule Packs with zero code.',
      cloneFrom: 'Base Template',
      packId: 'Pack ID (kebab-case)',
      packName: 'Pack Name',
      packDesc: 'Description',
      authorName: 'Author Attribution',
      mode: 'Target Mode',
      thresholdsTitle: 'Optical Target Thresholds',
      validBadge: 'Schema Valid (@chromalint/pack-schema)',
      invalidBadge: 'Schema Issues',
      applyLive: 'Apply Live to Canvas',
      saveLocal: 'Save to IndexedDB',
      copyJson: 'Copy .pack.json',
      downloadJson: 'Download .pack.json',
      savedNotice: 'Saved to local IndexedDB & registered in Style Packs!',
      close: 'Close',
    },
    byoAi: {
      title: 'Optional BYO AI Coach',
      privacyBadge: 'Sanitized JSON-Only · containsRawPixels: false',
      privacyDesc: 'Strictly transmits numeric OKLab metrics & hex swatches only. Zero artwork pixels or base64 data leave your device.',
      inspectPayload: 'Inspect Sanitized JSON',
      hidePayload: 'Hide JSON',
      provider: 'Coach Engine',
      providerOffline: 'Offline Deterministic Coach (Zero Network)',
      providerOpenai: 'OpenAI-Compatible API',
      providerGemini: 'Google Gemini API',
      providerClaude: 'Anthropic Claude API',
      providerOllama: 'Local Ollama (localhost)',
      model: 'Model ID',
      baseUrl: 'Custom Base URL (optional)',
      apiKey: 'API Key',
      rememberKey: 'Remember key in localStorage',
      rememberKeyHint: 'OFF by default (kept in RAM for this session only)',
      runCritique: 'Run Optical Critique',
      running: 'Generating critique…',
      summaryTitle: 'Diagnosis Summary',
      actionsTitle: 'Recommended Adjustments',
      noReportYet: 'Waiting for initial optical analysis…',
      close: 'Close',
    },
    streamer: {
      badge: 'STREAMER MODE',
      privacyMask: 'Paths Hidden',
      stepLabel: 'Step',
      captureStep: 'Save',
      playStep: 'Play',
      clearSteps: 'Clear',
      activeControl: 'Active',
      idleHint: 'Adjust any slider to project live optical rationale subtitles',
    },
  },

  zh: {
    app: {
      brand: 'ChromaLint',
      offlineBadge: '100% 本地',
      offlineTooltip: '100% 本地运行 · 零上传 — 所有 OKLab 光学分析与 WebGL2 调色均在本机完成。',
      characterLab: '角色配色 Lab',
      gameArtLab: '游戏美术 Lab',
      uploadImage: '导入图像 / PSD',
      loadDemoCase: '诊断案例',
      undo: '撤销',
      redo: '重做',
      gray18Toggle: '18% 审色灰',
      gray18Active: '18% 审色灰底 (#808080)',
      darkMatte: '中性工作室灰 (#3A3A3A)',
      tierL1: 'L1 速诊',
      tierL2: 'L2 设计师',
      tierL3: 'L3 技美 TA',
      streamerMode: '直播讲评',
      packStudio: '规则包工坊',
      byoAi: 'AI 教练',
      exportHub: '导出中心',
      zenModeExit: '退出专注模式 (Tab)',
      resetGrading: '重置',
    },
    cases: {
      title: '10 秒快速诊断示例',
      'case-merged-hair-collar': '发衣等明度粘连（轮廓融合）',
      'case-neon-accessory-hijack': '霓虹配饰抢戏（焦点竞争）',
      'case-muddy-greyscale-shadow': '纯黑脏灰暗部（阴影失活）',
      'case-sprite-background-melt': '角色融入背景（游戏可读性）',
    },
    canvas: {
      dropHint: '拖入 PNG / JPG / WebP / PSD 或按 Ctrl+V 粘贴',
      dropSubhint: '纯本地解码 · 图像永不离开你的设备',
      uploadBg: '载入背景',
      uploadFg: '载入角色/UI',
      dragSpriteHint: '拖拽前景角色经过亮部、阴影与高频噪点区，实时检测剪影分离度',
      spriteScale: '精灵缩放',
      resetSprite: '复位',
      splitBefore: '调整前',
      splitAfter: '调整后',
      splitOff: '关闭对比',
      splitVertical: '左右卷帘',
      splitHorizontal: '上下卷帘',
      splitDiagonal: '斜切对比',
      flashOriginal: '原图对照 (\\)',
      zoomFit: '适应画面',
      balanceBarTitle: '60-30-10 主次比例',
      balanceMain: '主色',
      balanceSec: '辅色',
      balanceAcc: '点缀',
      balance5050Warn: '主辅接近 50/50 对半分裂，建议拉开面积占比',
      silhouetteHud: '实时剪影分离',
      silhouetteDeltaL: '明度差 ΔL',
      silhouetteMelt: '融化率',
      silhouetteCvd: '最差色盲 ΔE',
      statusClear: '清晰分离',
      statusWarn: '边缘警告',
      statusMelt: '轮廓融化',
      miniCvd: '色盲监视',
      miniSquint: '15% 眯眼缩略',
      quickMenuTitle: '快捷轮盘',
      qmSquint: '眯眼模式',
      qmValue3: '三阶明度',
      qmSaliency: '吸睛雷达',
      qmSplit: '前后卷帘',
      qmGray18: '18% 中灰',
      qmResetView: '重置视图',
      overlayNormal: '正常',
      overlayValue3: '三阶明度',
      overlayValue5: '五阶明度',
      overlayContour: '等明度粘连',
      overlaySaliency: '吸睛雷达 (H)',
      overlaySquint: '眯眼 (S)',
      proofingNone: '校样: sRGB',
      proofingProtan: '红色盲模拟',
      proofingDeutan: '绿色盲模拟',
      proofingTritan: '蓝色盲模拟',
      proofingTn65: '65% sRGB 屏',
      proofingSunlight: '户外强光屏',
      pinAhaHint: '点击画面上的脉动诊断图钉，拖动单滑块 3 秒修复色彩问题',
      analyzing: 'OKLab 光学分析中…',
    },
    inspector: {
      collapse: '收起检视器',
      expand: '展开检视器',
      tabCheckup: '体检处方',
      tabTune: '参数精调',
      tabSubView: '参考小窗',
      stylePack: '风格光学参考包',
      applyStyleTint: '应用风格三路色调',
      opticalSummary: '客观光学读数 vs 风格参考区间',
      noIssuesTitle: '符合所选风格光学区间',
      noIssuesDesc: '当前明度分组、彩度焦点与暗部色相偏移均处于目标风格参考范围内。',
      measured: '当前测量',
      targetRange: '参考区间',
      applyFix: '一键应用处方',
      pinCount: '处定位',
      l1Section: 'L1 自然语言速修',
      l1SeparateContour: '拉开轮廓明度差',
      l1CalmChroma: '收敛抢戏高纯度',
      l1ShadowTemp: '暗部冷暖色相偏移',
      l2GlobalSection: 'L2 OKLCH 感知调色',
      deltaL: '明度 ΔL',
      deltaC: '彩度 ΔC',
      deltaH: '色相 Δh (°)',
      contrast: '明度反差',
      shadowLift: '暗部提亮',
      highlightPull: '高光收敛',
      segmentationSection: '局部选区与图层分割',
      toolNone: '浏览 / 移动',
      toolEyedropper: 'L1 柔选吸管',
      toolWand: 'L2 魔棒',
      toolBrush: 'L2 蒙版画笔',
      toolEraser: '橡皮擦',
      softPickActive: 'OKLab 柔选种子已激活',
      softPickHint: '点击画布吸取目标色彩区间，进行各向异性局部调色。',
      clearSoftPick: '清除柔选',
      wandTolerance: '魔棒容差 ΔE',
      brushRadius: '画笔半径 (px)',
      brushHardness: '画笔硬度',
      importPsd: '导入 .PSD 平涂图层',
      psdLayersTitle: '蒙版分区 (1–16)',
      addRegion: '+ 新建分区',
      lockRegion: '锁定',
      unlockRegion: '解锁',
      activeRegionGrade: '当前分区独立精调',
      gamutSection: '色域遮罩透镜轮盘',
      gamutEnable: '启用色域约束',
      gamutSnap: '柔和吸附强度',
      gamutBlinkOutliers: '越界闪烁警示',
      gamutDragHint: '拖拽多边形顶点，限制画面的 OKLab 允许色域',
      gamutPresetComp: '互补',
      gamutPresetAnalog: '邻近',
      gamutPresetTriad: '三角',
      gamutPresetSplit: '分裂补色',
      gamutPresetAtmos: '氛围',
      solid3dTitle: '3D OKLab 色域实体',
      solid3dMode2d: '2D 色域遮罩',
      solid3dMode3d: '3D OKLab 实体',
      solid3dOrbitPause: '暂停自动旋转',
      solid3dOrbitPlay: '恢复自动旋转',
      solid3dResetCamera: '重置相机视角',
      solid3dDragHint: '拖拽 3D 旋转',
      solid3dReadoutHull: 'sRGB 包络',
      solid3dReadoutCloud: '像素点云',
      solid3dReadoutGamut: '色域',
      l3LightingSection: 'L3 三路环境光照',
      threeWayStrength: '环境光混合强度',
      shadowTint: '暗部倾向 (a / b)',
      midTint: '中间调倾向 (a / b)',
      highlightTint: '高光倾向 (a / b)',
      shadowHueShift: '暗部色相偏转 (°)',
      quickExports: 'TA 快捷导出',
      subViewTitle: '情绪参考小窗 (Sub-View)',
      subViewUpload: '载入参考图',
      subViewSample: '提取当前画布',
      subViewEmpty: '载入情绪氛围参考图，自动提取 6 个主色 OKLCH 色票与明度跨度区间。',
      subViewSwatches: '提取的情绪主色票',
      subViewValueRange: '参考图明度跨度 (L)',
      subViewCopied: '已复制',
    },
    filmstrip: {
      variantsTitle: '方案胶片 (A–H)',
      captureVariant: '+ 记录方案',
      forkVariant: '分支',
      matrixCompare: '矩阵对比 (M)',
      blindTournament: '盲测淘汰赛',
      shiftSelectHint: 'Shift+点击多选进入矩阵对比',
      moodKeysTitle: '6 种环境氛围光',
      moodIntensity: '氛围强度',
      moodClear: '还原中性',
      factionsTitle: '阵营生物群系包',
      factionApply: '换色 LUT',
      shortcutBar:
        'Space 平移 · V 拖精灵 · \\ 原图 · C 卷帘 · S 眯眼 · G 明度 · H 吸睛 · 1-8 方案 · M 矩阵 · Tab 专注',
    },
    matrix: {
      title: '多方案矩阵对比',
      subtitle: '在中性工作室灰背景下并排审阅 A–H 角色配色方案。',
      selectActive: '设为当前',
      fork: '分支',
      close: '关闭',
      emptyHint: '请先在底部胶片栏记录至少 2 个方案再进行矩阵对比。',
    },
    tournament: {
      title: '盲测 A/B 淘汰赛',
      subtitle: '投票阶段自动隐藏方案名与数值参数，消除锚定偏见。',
      roundLabel: '第',
      matchLabel: '场对决',
      voteThis: '投给此方案',
      blindNotice: '方案名称与 OKLCH 参数将在决出胜者后揭晓',
      resultsTitle: '最终盲测排名（已揭晓名称）',
      exportOfflineHtml: '导出独立离线投票 HTML',
      restart: '重新开赛',
      applyWinner: '应用冠军方案',
      close: '关闭',
      needTwo: '请先创建至少 2 个角色方案（或切换至游戏美术 Lab 对 6 种氛围光进行盲测）。',
    },
    exportHub: {
      title: '导出中心',
      tabSwatches: '色板与设计令牌',
      tabSwapLut: '1D 换肤 LUT & Shader',
      tab3dLut: '3D 氛围光 LUT',
      tabTriageCard: '色彩体检卡',
      swatchesDesc: '将当前诊断提取的感知色板一键导出至各类绘画软件、游戏引擎与前端规范。',
      downloadAse: 'Adobe .ASE',
      downloadAco: 'Photoshop .ACO',
      downloadGpl: 'GIMP / Aseprite .GPL',
      downloadGodotTres: 'Godot .TRES',
      downloadCss: 'CSS 变量',
      downloadTokensJson: 'Design Tokens JSON',
      swapSourceVariants: '当前方案 / 诊断色板',
      swapSourceFaction: '阵营皮肤包',
      swapPreviewTitle: 'N×M 1D 换肤 LUT 纹理预览',
      downloadSwapPng: '下载 LUT .PNG',
      downloadSwapMeta: '下载 .meta.json',
      downloadGodotShader: 'Godot 4 .gdshader',
      downloadUnityShader: 'Unity URP .shader',
      copyCode: '复制着色器',
      copied: '已复制!',
      indexedRemapTitle: '像素画索引重映射 (PNG + JSON)',
      indexedRemapBtn: '导出索引重映射包',
      lut3dSourceLive: '当前实时调色',
      lut3dSourceMood: '环境氛围光预设',
      downloadCube: '33 阶 .CUBE LUT',
      downloadGodotStrip: 'Godot 4 Strip PNG',
      downloadUnityStrip: 'Unity URP Strip PNG',
      unityGreenFlipBadge: '已自动翻转绿轴（适配 Unity URP 顶原点 Y 坐标）',
      triageCardDesc: '生成高分辨率前后对比体检卡，内置光学诊断印章与 60-30-10 比例条。',
      aspect916: '9:16 竖版（B站动态 / 小红书 / 手机）',
      aspect169: '16:9 横版（桌面 / B站视频 / YouTube）',
      cardTitleLabel: '卡片标题',
      authorHandleLabel: '作者署名（可选）',
      renderPreview: '生成预览',
      downloadCardPng: '下载体检卡 PNG',
      exportGradedPng: '导出调色成品 PNG',
      close: '关闭',
    },
    packStudio: {
      title: '可视化规则包工坊',
      subtitle: '零代码定制风格光学阈值与三路色调，实时校验并导出可提交 PR 的 .pack.json。',
      cloneFrom: '基于模板克隆',
      packId: '规则包 ID (kebab-case)',
      packName: '规则包名称',
      packDesc: '风格说明',
      authorName: '作者署名',
      mode: '适用模式',
      thresholdsTitle: '光学参考阈值配置',
      validBadge: 'Schema 校验通过 (@chromalint/pack-schema)',
      invalidBadge: 'Schema 校验未通过',
      applyLive: '实时应用到画布',
      saveLocal: '保存到本地 IndexedDB',
      copyJson: '复制 .pack.json',
      downloadJson: '下载 .pack.json',
      savedNotice: '已保存至本地 IndexedDB 并加入风格参考包列表！',
      close: '关闭',
    },
    byoAi: {
      title: '可选 BYO AI 配色教练',
      privacyBadge: '仅传脱敏 JSON · containsRawPixels: false',
      privacyDesc: '严格只发送 OKLab 光学数值与色票 Hex，绝不上传任何图像像素或 Base64 数据。',
      inspectPayload: '查看脱敏 JSON 载荷',
      hidePayload: '收起 JSON',
      provider: 'AI 服务来源',
      providerOffline: '内置离线确定性教练（零联网）',
      providerOpenai: 'OpenAI 兼容接口',
      providerGemini: 'Google Gemini API',
      providerClaude: 'Anthropic Claude API',
      providerOllama: '本地 Ollama (localhost)',
      model: '模型 ID',
      baseUrl: '自定义接口地址（可选）',
      apiKey: 'API Key',
      rememberKey: '在 localStorage 中记住 Key',
      rememberKeyHint: '默认关闭（仅保留在当前会话内存中）',
      runCritique: '生成光学诊断建议',
      running: '正在生成建议…',
      summaryTitle: '综合诊断摘要',
      actionsTitle: '具体调色行动建议',
      noReportYet: '等待画布首次光学分析完成…',
      close: '关闭',
    },
    streamer: {
      badge: '直播讲评模式',
      privacyMask: '本地路径已隐藏',
      stepLabel: '步骤',
      captureStep: '记录',
      playStep: '回放',
      clearSteps: '清空',
      activeControl: '正在调节',
      idleHint: '拖动任意滑块将在底部投影因果原理字幕',
    },
  },

  ja: {
    app: {
      brand: 'ChromaLint',
      offlineBadge: '100% ローカル',
      offlineTooltip: '100% ローカル動作・アップロード無し — OKLab光学診断とWebGL2グレーディングは端末内で完結します。',
      characterLab: 'キャラクター Lab',
      gameArtLab: 'ゲームアート Lab',
      uploadImage: '画像 / PSD を開く',
      loadDemoCase: '診断ケース',
      undo: '元に戻す',
      redo: 'やり直し',
      gray18Toggle: '18% グレー',
      gray18Active: '18% 評価グレー (#808080)',
      darkMatte: 'スタジオマット (#3A3A3A)',
      tierL1: 'L1 トリアージ',
      tierL2: 'L2 デザイナー',
      tierL3: 'L3 テクニカル',
      streamerMode: '配信モード',
      packStudio: 'パック工房',
      byoAi: 'AI コーチ',
      exportHub: '書き出し',
      zenModeExit: '集中モード終了 (Tab)',
      resetGrading: 'リセット',
    },
    cases: {
      title: '10秒診断デモケース',
      'case-merged-hair-collar': '髪と襟の等明度癒着（輪郭融合）',
      'case-neon-accessory-hijack': 'ネオン装飾の焦点奪取（彩度競合）',
      'case-muddy-greyscale-shadow': '黒ずんだ濁り影（死んだシャドウ）',
      'case-sprite-background-melt': 'スプライト背景溶け込み（視認性）',
    },
    canvas: {
      dropHint: 'PNG / JPG / WebP / PSD をドロップ、または Ctrl+V で貼付',
      dropSubhint: '外部送信なし — ブラウザ内でローカル処理されます',
      uploadBg: '背景を読込',
      uploadFg: 'スプライト読込',
      dragSpriteHint: '前景スプライトを明部・影・ノイズ背景へドラッグして輪郭分離を確認',
      spriteScale: 'サイズ倍率',
      resetSprite: '位置リセット',
      splitBefore: '調整前',
      splitAfter: '調整後',
      splitOff: '分割オフ',
      splitVertical: '左右ワイプ',
      splitHorizontal: '上下ワイプ',
      splitDiagonal: '斜めワイプ',
      flashOriginal: '元画像表示 (\\)',
      zoomFit: '全体表示',
      balanceBarTitle: '60-30-10 配色比率',
      balanceMain: '主色',
      balanceSec: '副色',
      balanceAcc: 'アクセント',
      balance5050Warn: '50/50 均等分裂のリスク — 主色面積を明確に',
      silhouetteHud: 'シルエット分離',
      silhouetteDeltaL: '明度差 ΔL',
      silhouetteMelt: '溶け込み率',
      silhouetteCvd: '最悪色覚 ΔE',
      statusClear: '明瞭',
      statusWarn: '注意',
      statusMelt: '融解危険',
      miniCvd: '色覚モニタ',
      miniSquint: '15% 細目',
      quickMenuTitle: 'クイックメニュー',
      qmSquint: '細目表示',
      qmValue3: '3階調明度',
      qmSaliency: '視線レーダー',
      qmSplit: '前後ワイプ',
      qmGray18: '18% グレー',
      qmResetView: '表示リセット',
      overlayNormal: '通常',
      overlayValue3: '3階調明度',
      overlayValue5: '5階調明度',
      overlayContour: '等明度癒着',
      overlaySaliency: '視線 (H)',
      overlaySquint: '細目 (S)',
      proofingNone: '校正: sRGB',
      proofingProtan: '1型色覚 (P)',
      proofingDeutan: '2型色覚 (D)',
      proofingTritan: '3型色覚 (T)',
      proofingTn65: '65% sRGB TN',
      proofingSunlight: '屋外太陽光',
      pinAhaHint: '脈動する診断ピンをクリックし、1スライダーで即座に補正できます',
      analyzing: 'OKLab 光学解析中…',
    },
    inspector: {
      collapse: 'インスペクタを閉じる',
      expand: 'インスペクタを開く',
      tabCheckup: '診断処方',
      tabTune: 'パラメータ調整',
      tabSubView: 'リファレンス',
      stylePack: 'スタイル基準パック',
      applyStyleTint: '3ウェイ色調を適用',
      opticalSummary: '客観光学値 vs スタイル基準',
      noIssuesTitle: 'スタイル基準範囲内',
      noIssuesDesc: '明度グループ・彩度焦点・影の色相シフトはすべて選択スタイル基準内です。',
      measured: '実測値',
      targetRange: '基準',
      applyFix: '処方を適用',
      pinCount: '箇所',
      l1Section: 'L1 自然言語クイック補正',
      l1SeparateContour: '輪郭の明度差を分離',
      l1CalmChroma: '邪魔な高彩度を抑える',
      l1ShadowTemp: '影の寒暖色相シフト',
      l2GlobalSection: 'L2 OKLCH 知覚グレーディング',
      deltaL: '明度 ΔL',
      deltaC: '彩度 ΔC',
      deltaH: '色相 Δh (°)',
      contrast: '明度コントラスト',
      shadowLift: 'シャドウ持ち上げ',
      highlightPull: 'ハイライト抑制',
      segmentationSection: 'ローカルマスク＆分割',
      toolNone: '表示 / 移動',
      toolEyedropper: 'L1 ソフト抽出',
      toolWand: 'L2 自動選択',
      toolBrush: 'L2 ブラシ',
      toolEraser: '消しゴム',
      softPickActive: 'OKLab ソフト選択中',
      softPickHint: 'キャンバスをクリックして色域シードを抽出します。',
      clearSoftPick: 'シード解除',
      wandTolerance: '許容差 ΔE',
      brushRadius: 'ブラシ半径 (px)',
      brushHardness: '硬さ',
      importPsd: '.PSD レイヤー取込',
      psdLayersTitle: 'マスク領域 (1–16)',
      addRegion: '+ 領域追加',
      lockRegion: 'ロック',
      unlockRegion: '解除',
      activeRegionGrade: '選択領域の個別調整',
      gamutSection: 'ガマットマスク・レンズ',
      gamutEnable: 'ガマット制限を有効化',
      gamutSnap: 'ソフト吸着強度',
      gamutBlinkOutliers: '範囲外点滅警告',
      gamutDragHint: '多角形の頂点をドラッグして許可色域を造形',
      gamutPresetComp: '補色',
      gamutPresetAnalog: '類似色',
      gamutPresetTriad: 'トライアド',
      gamutPresetSplit: '分裂補色',
      gamutPresetAtmos: '大気',
      solid3dTitle: '3D OKLab 色域ソリッド',
      solid3dMode2d: '2D ガマットマスク',
      solid3dMode3d: '3D OKLab ソリッド',
      solid3dOrbitPause: '自動回転を一時停止',
      solid3dOrbitPlay: '自動回転を再開',
      solid3dResetCamera: 'カメラ視点をリセット',
      solid3dDragHint: 'ドラッグで 3D 回転',
      solid3dReadoutHull: 'sRGB 外殻',
      solid3dReadoutCloud: 'px 点群',
      solid3dReadoutGamut: '色域',
      l3LightingSection: 'L3 3ウェイ環境ライティング',
      threeWayStrength: 'ライティング強度',
      shadowTint: 'シャドウ色味 (a / b)',
      midTint: '中間調色味 (a / b)',
      highlightTint: 'ハイライト色味 (a / b)',
      shadowHueShift: '影色相シフト (°)',
      quickExports: 'TA クイック出力',
      subViewTitle: 'リファレンス Sub-View',
      subViewUpload: '参考画像を読込',
      subViewSample: '現在の画像から抽出',
      subViewEmpty: 'ムード参考画像を読み込むと主要6色のOKLCHスウォッチと明度幅を表示します。',
      subViewSwatches: '抽出ムードスウォッチ',
      subViewValueRange: '参考明度レンジ (L)',
      subViewCopied: 'コピー済',
    },
    filmstrip: {
      variantsTitle: 'バリアント (A–H)',
      captureVariant: '+ 保存',
      forkVariant: '複製',
      matrixCompare: 'マトリクス (M)',
      blindTournament: 'ブラインド A/B',
      shiftSelectHint: 'Shift+クリックで複数比較',
      moodKeysTitle: '6 ムードキー',
      moodIntensity: '適用度',
      moodClear: '中立',
      factionsTitle: '陣営パック',
      factionApply: 'Swap LUT',
      shortcutBar:
        'Space パン · V スプライト移動 · \\ 元画像 · C 分割 · S 細目 · G 明度 · H 視線 · 1-8 案 · M 比較 · Tab 集中',
    },
    matrix: {
      title: 'バリアント・マトリクス比較',
      subtitle: '中立グレー環境下で A–H の配色案を並べて比較します。',
      selectActive: '適用',
      fork: '分岐',
      close: '閉じる',
      emptyHint: '比較するには下部フィルムストリップに2案以上保存してください。',
    },
    tournament: {
      title: 'ブラインド A/B トーナメント',
      subtitle: '投票中は名前と数値を非表示にし、先入観のない配色選定を行います。',
      roundLabel: 'ラウンド',
      matchLabel: '試合',
      voteThis: 'こちらを選ぶ',
      blindNotice: 'ラベルとOKLCH数値は終了後に公開されます',
      resultsTitle: '最終順位（ラベル公開）',
      exportOfflineHtml: 'オフライン投票HTMLを書き出し',
      restart: '再トーナメント',
      applyWinner: '優勝案を適用',
      close: '閉じる',
      needTwo: 'ブラインド投票には2案以上（またはゲームアートLabの6ムードキー）が必要です。',
    },
    exportHub: {
      title: 'エクスポートハブ',
      tabSwatches: 'スウォッチ & トークン',
      tabSwapLut: '1D Swap LUT & シェーダー',
      tab3dLut: '3D 環境 LUT',
      tabTriageCard: '診断カード PNG',
      swatchesDesc: '現在の診断パレットをペイントツール・ゲームエンジン・CSSトークン形式で書き出します。',
      downloadAse: 'Adobe .ASE',
      downloadAco: 'Photoshop .ACO',
      downloadGpl: 'GIMP / Aseprite .GPL',
      downloadGodotTres: 'Godot .TRES',
      downloadCss: 'CSS 変数',
      downloadTokensJson: 'Design Tokens JSON',
      swapSourceVariants: '現在の案 / 診断パレット',
      swapSourceFaction: '陣営パック',
      swapPreviewTitle: 'N×M 1D パレットスワップ LUT プレビュー',
      downloadSwapPng: 'LUT .PNG を保存',
      downloadSwapMeta: '.meta.json を保存',
      downloadGodotShader: 'Godot 4 .gdshader',
      downloadUnityShader: 'Unity URP .shader',
      copyCode: 'コードをコピー',
      copied: 'コピー済!',
      indexedRemapTitle: 'インデックス・リマップ (PNG + JSON)',
      indexedRemapBtn: 'インデックス出力',
      lut3dSourceLive: '現在のライブ調色',
      lut3dSourceMood: 'ムードキープリセット',
      downloadCube: '33点 .CUBE LUT',
      downloadGodotStrip: 'Godot 4 Strip PNG',
      downloadUnityStrip: 'Unity URP Strip PNG',
      unityGreenFlipBadge: 'グリーン軸自動反転済み（Unity URP トップ原点Y対応）',
      triageCardDesc: 'Before/After比較と光学スタンプ・60-30-10バー付きの診断カード画像を生成します。',
      aspect916: '9:16 縦長（モバイル / SNS）',
      aspect169: '16:9 横長（デスクトップ / YouTube）',
      cardTitleLabel: 'カードタイトル',
      authorHandleLabel: 'クレジット表記（任意）',
      renderPreview: 'プレビュー生成',
      downloadCardPng: '診断カード PNG 保存',
      exportGradedPng: '調整後アート PNG 保存',
      close: '閉じる',
    },
    packStudio: {
      title: 'ビジュアル・パック工房',
      subtitle: 'ノーコードでスタイル基準パックを作成・スキーマ検証し、.pack.jsonを書き出します。',
      cloneFrom: 'ベーステンプレート',
      packId: 'パック ID (kebab-case)',
      packName: 'パック名',
      packDesc: '説明',
      authorName: '作成者',
      mode: '対象モード',
      thresholdsTitle: '光学目標しきい値',
      validBadge: 'スキーマ検証OK (@chromalint/pack-schema)',
      invalidBadge: 'スキーマエラーあり',
      applyLive: 'キャンバスに即時適用',
      saveLocal: 'ローカル IndexedDB へ保存',
      copyJson: '.pack.json をコピー',
      downloadJson: '.pack.json を保存',
      savedNotice: 'ローカル IndexedDB に保存しスタイル一覧へ追加しました。',
      close: '閉じる',
    },
    byoAi: {
      title: '任意 BYO AI コーチ',
      privacyBadge: '匿名JSONのみ送信 · containsRawPixels: false',
      privacyDesc: 'OKLab数値指標とスウォッチHEXのみ送信。画像ピクセルやBase64は一切送信されません。',
      inspectPayload: '送信JSONを確認',
      hidePayload: 'JSONを隠す',
      provider: 'プロバイダー',
      providerOffline: 'オフライン決定論コーチ（通信無し）',
      providerOpenai: 'OpenAI 互換 API',
      providerGemini: 'Google Gemini API',
      providerClaude: 'Anthropic Claude API',
      providerOllama: 'ローカル Ollama (localhost)',
      model: 'モデル ID',
      baseUrl: 'カスタム Base URL（任意）',
      apiKey: 'API キー',
      rememberKey: 'localStorage にキーを保存',
      rememberKeyHint: 'デフォルトOFF（セッションメモリのみ保持）',
      runCritique: '光学アドバイスを生成',
      running: '生成中…',
      summaryTitle: '診断サマリー',
      actionsTitle: '推奨アクション',
      noReportYet: '初回光学解析を待機中…',
      close: '閉じる',
    },
    streamer: {
      badge: '配信モード',
      privacyMask: 'パス非表示',
      stepLabel: 'ステップ',
      captureStep: '記録',
      playStep: '再生',
      clearSteps: '消去',
      activeControl: '操作中',
      idleHint: 'スライダーを動かすと光学根拠の字幕が表示されます',
    },
  },
};
