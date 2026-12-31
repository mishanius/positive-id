/**
 * The menu stands on the screen before the city is ready. Until then its start button shows how far the work is, and
 * remembers a tap: the mission begins as soon as it can.
 */
export class Waiting {
  /** the mission the player has already chosen, 0: none */
  wish = 0
  private share = 0
  private other: () => number = () => 0
  private root: HTMLElement
  // the menu builds its page anew when the player comes back from the settings: so the button is looked for again and again
  private timer = setInterval(() => this.show(), 150)

  constructor(root: HTMLElement) { this.root = root; this.show() }

  progress(share: number): void { this.share = Math.max(this.share, share) }

  /** Something else that moves the bar, asked again and again. */
  also(share: () => number): void { this.other = share }

  private show(): void {
    this.progress(this.other())
    const button = this.root.querySelector<HTMLButtonElement>('.title button.main'), percent = Math.floor(this.share * 100)
    if (!button) return
    const text = `${this.wish ? 'Starts in a moment' : 'Preparing the city'} ... ${percent}%`
    if (button.textContent !== text) button.textContent = text
    button.style.background = `linear-gradient(90deg, #fff ${percent}%, #8b9d97 ${percent}%)`
    button.style.fontSize = '14px'
  }

  /** The city is ready: the button is a button again. */
  end(): void {
    clearInterval(this.timer)
    const button = this.root.querySelector<HTMLButtonElement>('.title button.main')
    if (button) { button.textContent = 'Start'; button.removeAttribute('style') }
  }
}
