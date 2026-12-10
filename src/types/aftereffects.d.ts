declare module "aftereffects" {
  type Enum = Record<string, number>;

  interface DeferredCall {
    readonly duration: number;
    wait(): unknown;
  }

  interface Effect {
    displayName: string;
    matchName: string;
    category: string;
    version: string;
  }

  interface Font {
    postScriptName: string;
    familyName: string;
    nativeFamilyName: string;
    nativeStyleName: string;
    styleName: string;
    fullName: string;
    hasGlyphsFor(text: string): boolean;
  }

  interface Fonts {
    readonly allFonts: Font[][];
    getFontsByPostScriptName(name: string): Font[];
    readonly missingOrSubstitutedFonts: Font[];
  }

  interface Application {
    readonly project: Project;
    readonly effects: Effect[];
    readonly fonts: Fonts;
    readonly version: string;
    readonly isBeta: boolean;
    readonly isoLanguage: string;
    readonly getAppTheme: string;
    beginUndoGroup(name: string): boolean;
    executeCommand(commandId: number): boolean;
    endUndoGroup(): boolean;
  }

  interface Item {
    readonly id: number;
    name: string;
    comment: string;
    label: number;
    parentFolder: FolderItem;
    readonly typeName: string;
    remove(): void;
  }

  interface FolderItem extends Item {
    readonly numItems: number;
    item(index: number): Item;
  }

  interface FootageSource {
    readonly isStill: boolean;
    readonly hasAlpha: boolean;
    readonly nativeFrameRate: number;
    readonly displayFrameRate: number;
    conformFrameRate: number;
    alphaMode: number;
    invertAlpha: boolean;
    loop: number;
    premulColor: number[];
    fieldSeparationType: number;
    removePulldown: number;
  }

  interface FootageItem extends Item {
    readonly width: number;
    readonly height: number;
    readonly duration: number;
    readonly frameRate: number;
    readonly file: string | null;
    readonly mainSource: FootageSource;
    readonly footageMissing: boolean;
    useProxy: boolean;
    readonly proxySource: FootageSource | null;
    setProxy(path: string): boolean;
    setProxyToNone(): boolean;
    readonly hasVideo: boolean;
    readonly hasAudio: boolean;
    replace(path: string): void;
    replaceWithSequence(path: string, forceAlphabetical: boolean): void;
    replaceWithSolid(color: number[], name: string, width: number, height: number, pixelAspect: number): void;
    replaceWithPlaceholder(name: string, width: number, height: number, frameRate: number, duration: number): void;
  }

  interface CompItem extends Item {
    width: number;
    height: number;
    pixelAspect: number;
    frameRate: number;
    readonly frameDuration: number;
    duration: number;
    time: number;
    workAreaStart: number;
    workAreaDuration: number;
    displayStartTime: number;
    dropFrame: boolean;
    bgColor: number[];
    motionBlur: boolean;
    shutterAngle: number;
    shutterPhase: number;
    motionBlurSamplesPerFrame: number;
    resolutionFactor: number[];
    renderer: string;
    readonly renderers: string[];
    frameBlending: boolean;
    hideShyLayers: boolean;
    readonly numLayers: number;
    readonly layers: LayerCollection;
    readonly selectedLayers: Layer[];
    readonly selectedProperties: PropertyBase[];
    readonly markerProperty: Property;
    layer(index: number): Layer;
    saveFrameToPng(seconds: number, path: string): DeferredCall;
    openInViewer(): unknown;
    duplicate(): CompItem;
    saveDraftFrameToPng(seconds: number, path: string): DeferredCall;
  }

  interface LayerCollection {
    readonly length: number;
    add(item: Item, duration?: number): Layer;
    addSolid(color: number[], name: string, width: number, height: number, pixelAspect: number, duration?: number): Layer;
    addText(sourceText?: string): Layer;
    addBoxText(size: number[], sourceText?: string): Layer;
    addShape(): Layer;
    addNull(duration?: number): Layer;
    addCamera(name: string, centerPoint: number[]): Layer;
    addLight(name: string, centerPoint: number[]): Layer;
    precompose(layerIndices: number[], name: string, moveAllAttributes?: boolean): CompItem;
  }

  interface PropertyBase {
    name: string;
    readonly matchName: string;
    readonly propertyIndex: number;
    readonly propertyDepth: number;
    readonly propertyType: number;
    readonly parentProperty: PropertyGroup | null;
    enabled: boolean;
    readonly canSetEnabled: boolean;
    readonly isEffect: boolean;
    readonly isMask: boolean;
    readonly elided: boolean;
    readonly isModified: boolean;
    selected: boolean;
    remove(): void;
    moveTo(newIndex: number): void;
  }

  interface PropertyGroup extends PropertyBase {
    readonly numProperties: number;
    property(indexOrName: number | string): PropertyBase | null;
    addProperty(matchName: string): PropertyBase;
    canAddProperty(matchName: string): boolean;
  }

  interface KeyframeEase {
    speed: number;
    influence: number;
  }

  interface Property extends PropertyBase {
    readonly propertyValueType: number;
    readonly value: unknown;
    readonly numKeys: number;
    readonly selectedKeys: number[];
    readonly dimensionsSeparated?: boolean;
    readonly isSpatial: boolean;
    readonly canVaryOverTime: boolean;
    readonly canSetExpression: boolean;
    expression: string;
    expressionEnabled: boolean;
    readonly expressionError: string;
    readonly unitsText: string;
    readonly hasMin: boolean;
    readonly hasMax: boolean;
    readonly minValue: number;
    readonly maxValue: number;
    readonly isDropdownEffect: boolean;
    setValue(value: unknown): void;
    setValueAtTime(time: number, value: unknown): void;
    setValueAtKey(keyIndex: number, value: unknown): void;
    valueAtTime(time: number, preExpression: boolean): unknown;
    addKey(time: number): number;
    removeKey(keyIndex: number): boolean;
    nearestKeyIndex(time: number): number;
    keyTime(keyIndex: number): number;
    keyValue(keyIndex: number): unknown;
    keyInInterpolationType(keyIndex: number): number;
    keyOutInterpolationType(keyIndex: number): number;
    keyInTemporalEase(keyIndex: number): KeyframeEase[];
    keyOutTemporalEase(keyIndex: number): KeyframeEase[];
    keyInSpatialTangent(keyIndex: number): number[];
    keyOutSpatialTangent(keyIndex: number): number[];
    keyRoving(keyIndex: number): boolean;
    keyTemporalContinuous(keyIndex: number): boolean;
    keyTemporalAutoBezier(keyIndex: number): boolean;
    keyLabel(keyIndex: number): number;
    setInterpolationTypeAtKey(keyIndex: number, inType: number, outType?: number): boolean;
    setTemporalEaseAtKey(keyIndex: number, inEase: KeyframeEase[], outEase?: KeyframeEase[]): boolean;
    setSpatialTangentsAtKey(keyIndex: number, inTangent: number[], outTangent?: number[]): boolean;
    setRovingAtKey(keyIndex: number, value: boolean): boolean;
    setTemporalContinuousAtKey(keyIndex: number, value: boolean): boolean;
    setTemporalAutoBezierAtKey(keyIndex: number, value: boolean): boolean;
    setLabelAtKey(keyIndex: number, label: number): boolean;
    canAddToMotionGraphicsTemplate(comp: CompItem): boolean;
    addToMotionGraphicsTemplateAs(comp: CompItem, name: string): boolean;
  }

  interface Layer extends PropertyGroup {
    readonly id: number;
    readonly index: number;
    readonly containingComp: CompItem;
    readonly nullLayer: boolean;
    readonly hasVideo: boolean;
    inPoint: number;
    outPoint: number;
    startTime: number;
    stretch: number;
    parent: Layer | null;
    shy: boolean;
    solo: boolean;
    locked: boolean;
    label: number;
    comment: string;
    autoOrient: number;
    adjustmentLayer: boolean;
    readonly selectedProperties: PropertyBase[];
    threeDLayer?: boolean;
    lightType?: number;
    guideLayer?: boolean;
    motionBlur?: boolean;
    blendingMode?: number;
    quality?: number;
    collapseTransformation?: boolean;
    timeRemapEnabled?: boolean;
    readonly source?: Item | null;
    readonly hasTrackMatte?: boolean;
    readonly trackMatteLayer?: Layer | null;
    readonly trackMatteType?: number;
    setTrackMatte?(layer: Layer | null, type: number): boolean;
    removeTrackMatte?(): void;
    duplicate(): Layer;
    moveBefore(layer: Layer): void;
    moveAfter(layer: Layer): void;
    moveToBeginning(): void;
    moveToEnd(): void;
    copyToComp(comp: CompItem): boolean;
    audioEnabled?: boolean;
    readonly hasAudio?: boolean;
    audioActiveAtTime?(time: number): boolean;
    sourceRectAtTime?(time: number, includeExtents: boolean): { left: number; top: number; width: number; height: number };
    sourcePointToComp?(point: number[]): number[];
    calculateTransformFromPoints?(topLeft: number[], topRight: number[], bottomRight: number[]): {
      anchorPoint: number[];
      position: number[];
      xRotation: number;
      yRotation: number;
      zRotation: number;
      scale: number[];
    };
    applyPreset?(path: string): boolean;
  }

  interface TextDocument {
    text: string;
    font: string;
    fontSize: number;
    fillColor: number[];
    strokeColor: number[];
    strokeWidth: number;
    applyFill: boolean;
    applyStroke: boolean;
    tracking: number;
    leading: number;
    justification: number;
    characterRange(start: number, end: number): CharacterRange;
    paragraphRange(start: number, end?: number): { characterRange(): CharacterRange };
    readonly paragraphCount: number;
    spaceBefore: number;
    spaceAfter: number;
    firstLineIndent: number;
    startIndent: number;
    endIndent: number;
    autoLeading: boolean;
    leadingType: number;
    direction: number;
    everyLineComposer: boolean;
    hangingRoman: boolean;
    readonly boxText: boolean;
    boxTextSize: number[];
  }

  interface CharacterRange {
    font: string;
    fontSize: number;
    fillColor: number[];
    strokeColor: number[];
    strokeWidth: number;
    applyFill: boolean;
    applyStroke: boolean;
    tracking: number;
    leading: number;
  }

  interface MarkerValue {
    comment: string;
    duration: number;
    chapter: string;
    url: string;
    frameTarget: string;
    cuePointName: string;
    label: number;
    protectedRegion: boolean;
  }

  interface Shape {
    vertices: number[][];
    inTangents: number[][];
    outTangents: number[][];
    closed: boolean;
  }

  interface ImportOptions {
    file: string;
    sequence: boolean;
    forceAlphabetical: boolean;
    importAs: number;
    canImportAs(type: number): boolean;
  }

  interface RenderQueue {
    readonly numItems: number;
    readonly rendering: boolean;
    readonly lastError: string;
    render(skipCheck?: boolean): void;
    item(index: number): RenderQueueItem;
    readonly items: { add(comp: CompItem): RenderQueueItem };
  }

  interface RenderQueueItem {
    readonly comp: CompItem;
    readonly status: number;
    readonly elapsedSeconds: number;
    readonly numOutputModules: number;
    readonly templates: string[];
    applyTemplate(name: string): void;
    outputModule(index: number): OutputModule;
    remove(): void;
  }

  interface OutputModule {
    file: string;
    readonly name: string;
    readonly templates: string[];
    applyTemplate(name: string): void;
  }

  interface Project {
    readonly file: string;
    readonly dirty: boolean;
    readonly numItems: number;
    readonly activeItem: Item | null;
    readonly selection: Item[];
    readonly rootFolder: FolderItem;
    readonly items: {
      addComp(name: string, width: number, height: number, pixelAspect: number, duration: number, frameRate: number): CompItem;
      addFolder(name: string): FolderItem;
    };
    readonly renderQueue: RenderQueue;
    xmpPacket: string;
    bitsPerChannel: number;
    workingSpace: string;
    linearBlending: boolean | number;
    timeDisplayType: number;
    expressionEngine: string;
    item(index: number): Item;
    itemByID(id: number): Item;
    layerByID(id: number): Layer | null;
    importFile(options: ImportOptions): FootageItem;
    importPlaceholder(name: string, width: number, height: number, frameRate: number, duration: number): FootageItem;
    readonly usedFonts: Array<{ font: Font; usedAt: Array<{ layerID: number; layerTimeD: number }> }>;
  }

  export const app: Application;
  export const ImportOptions: new (path?: string) => ImportOptions;
  export const PropertyType: Enum;
  export const PropertyValueType: Enum;
  export const KeyframeInterpolationType: Enum;
  export const BlendingMode: Enum;
  export const TrackMatteType: Enum;
  export const LayerQuality: Enum;
  export const AutoOrientType: Enum;
  export const LightType: Enum;
  export const ImportAsType: Enum;
  export const RQItemStatus: Enum;
  export const TimeDisplayType: Enum | undefined;
  export const ParagraphJustification: Enum;
  export const LeadingType: Enum;
  export const ParagraphDirection: Enum;
  export const AlphaMode: Enum;
  export const FieldSeparationType: Enum;
}
