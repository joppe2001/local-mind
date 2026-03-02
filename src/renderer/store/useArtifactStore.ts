import { create } from 'zustand'

interface ArtifactState {
  content: string | null
  title: string
  setArtifact: (content: string, title: string) => void
  clearArtifact: () => void
}

export const useArtifactStore = create<ArtifactState>((set) => ({
  content: null,
  title: '',
  setArtifact: (content, title) => set({ content, title }),
  clearArtifact: () => set({ content: null, title: '' })
}))
