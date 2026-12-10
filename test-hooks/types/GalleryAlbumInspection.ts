/** The user albums with one title, read back on iOS. */
export interface GalleryAlbumInspection {
  /** How many user albums have exactly this title. */
  albumsWithTitle: number;
  /** Whether the first such album, in Photos' order, holds the asset. */
  assetInFirstAlbum: boolean;
}
