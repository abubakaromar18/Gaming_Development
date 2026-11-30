package gamedev.achievements.core;

import java.util.ArrayList;
import java.util.List;

/** Test double that records every callback as a compact string such as "unlock:first" or "progress:coins 2/8". */
final class RecordingListener implements AchievementListener {

    final List<String> log = new ArrayList<>();

    @Override
    public void onProgress(AchievementDefinition definition, Progress progress) {
        log.add("progress:%s %d/%d".formatted(definition.id(), progress.current(), progress.target()));
    }

    @Override
    public void onUnlocked(Unlock unlock) {
        log.add((unlock.retroactive() ? "retro:" : "unlock:") + unlock.definition().id());
    }
}
