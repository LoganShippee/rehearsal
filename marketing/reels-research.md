# Reels production research

Reviewed December 2026. The [production template](reels-template.md) applies these sources to Rehearsal's existing capture and editing workflow.

| Source | Application |
| --- | --- |
| [Instagram's creator Best Practices hub](https://about.fb.com/news/2024/10/best-practices-education-hub-creators-instagram/) | Establish the problem or result early. Use account-specific guidance in the Professional Dashboard when deciding what post length and cadence to test. |
| [Meta's Reels creative guidance](https://business-auth.facebook.com/business/ads/facebook-instagram-reels-ads) | Design for a vertical 9:16 frame with sound, then check text against the platform overlays. Meta's guidance is for ads. Use it as a conservative reference for organic posts and check the actual placement in preview. |
| [Instagram's Reels insights](https://about.fb.com/news/2023/04/instagram-reels-trending-audio-and-gifts-updates/) | Compare average watch time where available between videos with similar purposes. Test where the hook lands and whether the proof arrives early enough. |
| [W3C caption guidance](https://www.w3.org/WAI/media/av/captions/) | Review speech recognition output for accuracy, synchronize it to the recording, and caption sound cues that carry meaning. |
| [Remotion Agent Skills](https://www.remotion.dev/docs/agents/skills) and [animation interpolation](https://www.remotion.dev/docs/interpolate) | Borrow the frame-based approach for motion. Specify the source, cue, states, and readable holds. Rehearsal's Playwright and FFmpeg pipeline can render motion from explicit frame numbers without a new dependency. |
| [Adobe on keyframe interpolation](https://helpx.adobe.com/after-effects/desktop/animate-in-after-effects/animation-keyframes/keyframe-interpolation.html) | Ease entrances and stops on slides, pans, and callouts. Give important text and UI a motionless reading hold. Check connected transitions together. |

## Short-form editing skills and references

| Source | What to use for Rehearsal |
| --- | --- |
| [Agent Video Editor](https://github.com/kmilo93sd/agent-video-editor) | Use its narrated screen tutorial and caption guidance as an editing reference. Cue graphics to the spoken idea, then leave time to read a click and its result. |
| [Remotion Agent Skills](https://www.remotion.dev/docs/agents/skills) | Use the motion and sequencing guidance for easing, staggered entrances, and connecting shots. Specify those timings in Rehearsal’s existing renderer. |
| [TikTok Creative Codes](https://ads.tiktok.com/business/en/creative-codes) | Use the vertical safe area and hook, demonstration, and close structure as a short-form reference. Check final placement against actual Instagram and Facebook overlays. |

Use [Rehearsal’s design guide](reels-design.md) and [UI conventions](../docs/ui-conventions.md) for the art direction. For the Sight Reading opening, stack a few setup steps in white cards with blue accents, then clear the stack on the line about the choir singing. Keep the score and classroom demo as actual app captures. Use calm motion and a reading hold for the demo.

## Prompt for a new animation

> Use the supplied screenshot and approved callout. Start at the storyboard cue. Keep the full target control and result in frame. Ease into the settled state, hold for reading, then connect the exit to the next shot. Keep text editable and use matchable Rehearsal colors and type. Show the settled frame and the exit against the next shot before rendering the reel.
