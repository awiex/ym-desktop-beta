use std::collections::HashSet;

use crate::api::models::Track;
use serde::{Deserialize, Serialize};

/// Режим повтора очереди.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RepeatMode {
    #[default]
    None,
    All,
    One,
}

/// Очередь воспроизведения с курсором текущего трека.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct PlayQueue {
    tracks: Vec<Track>,
    current_index: Option<usize>,
    repeat: RepeatMode,
    shuffle_order: Option<Vec<usize>>,
}

impl PlayQueue {
    pub(crate) fn for_resume(&self, index: Option<usize>) -> Self {
        let mut queue = self.clone();
        queue.current_index = index.filter(|&index| index < queue.tracks.len());
        queue
    }

    pub(crate) fn validate_resume(&mut self) {
        self.current_index = self.current_index.filter(|&index| {
            self.tracks
                .get(index)
                .is_some_and(|track| !track.id.is_empty())
        });
        if self.shuffle_order.as_ref().is_some_and(|order| {
            order.len() != self.tracks.len()
                || order.iter().any(|&index| index >= self.tracks.len())
                || order.iter().collect::<HashSet<_>>().len() != order.len()
        }) {
            self.build_shuffle_order();
        }
    }

    pub fn set_tracks(&mut self, tracks: Vec<Track>, start_index: Option<usize>) {
        self.tracks = tracks;
        self.current_index = start_index.filter(|&i| i < self.tracks.len());
        if self.is_shuffled() {
            self.build_shuffle_order();
        }
    }

    /// Добавляет треки в конец очереди, избегая повторов недавно добавленных ID.
    pub fn append_unique_tracks(&mut self, extra: Vec<Track>) -> usize {
        let mut existing: HashSet<String> = self.tracks.iter().map(|t| t.id.clone()).collect();
        let mut added = 0;
        for track in extra {
            if !track.id.is_empty() && existing.insert(track.id.clone()) {
                if let Some(order) = &mut self.shuffle_order {
                    order.push(self.tracks.len());
                }
                self.tracks.push(track);
                added += 1;
            }
        }
        added
    }

    /// Вставляет трек сразу после текущего (или в начало, если очередь пуста).
    pub fn insert_next(&mut self, track: Track) {
        let index = self
            .current_index
            .map_or(self.tracks.len(), |index| index + 1);
        self.tracks.insert(index, track);
        if let Some(order) = &mut self.shuffle_order {
            let position = self
                .current_index
                .and_then(|current| order.iter().position(|&i| i == current));
            for entry in order.iter_mut() {
                if *entry >= index {
                    *entry += 1;
                }
            }
            order.insert(position.map_or(order.len(), |i| i + 1), index);
        }
    }

    pub(crate) fn remove(&mut self, index: usize, wave: bool) -> bool {
        if index >= self.tracks.len() {
            return false;
        }
        let current = if self.current_index == Some(index) {
            self.next_index(false, wave).filter(|&next| next != index)
        } else {
            self.current_index
        };
        let shifted = |entry| entry - usize::from(entry > index);
        self.tracks.remove(index);
        self.current_index = current.map(shifted);
        if let Some(order) = &mut self.shuffle_order {
            order.retain(|&entry| entry != index);
            order.iter_mut().for_each(|entry| *entry = shifted(*entry));
        }
        true
    }

    pub(crate) fn move_track(&mut self, from: usize, to: usize) -> bool {
        if from == to || from >= self.tracks.len() || to >= self.tracks.len() {
            return false;
        }
        let track = self.tracks.remove(from);
        self.tracks.insert(to, track);
        let shifted = |entry| match entry {
            entry if entry == from => to,
            entry if from < entry && entry <= to => entry - 1,
            entry if to <= entry && entry < from => entry + 1,
            entry => entry,
        };
        self.current_index = self.current_index.map(shifted);
        if let Some(order) = &mut self.shuffle_order {
            order.retain(|&entry| entry != from);
            let target = order
                .iter()
                .position(|&entry| entry == to)
                .unwrap_or(order.len());
            order.insert((target + usize::from(from < to)).min(order.len()), from);
            order.iter_mut().for_each(|entry| *entry = shifted(*entry));
        }
        true
    }

    pub(crate) fn clear_pending(&mut self) {
        let current = self.current_index.map(|index| self.tracks.remove(index));
        let index = current.as_ref().map(|_| 0);
        self.set_tracks(current.into_iter().collect(), index);
    }

    pub fn set_repeat(&mut self, repeat: RepeatMode) {
        self.repeat = repeat;
    }

    pub fn repeat(&self) -> RepeatMode {
        self.repeat
    }

    pub fn is_shuffled(&self) -> bool {
        self.shuffle_order.is_some()
    }

    pub fn toggle_shuffle(&mut self) {
        if self.is_shuffled() {
            self.shuffle_order = None;
        } else {
            self.build_shuffle_order();
        }
    }

    fn build_shuffle_order(&mut self) {
        let mut order: Vec<_> = (0..self.tracks.len())
            .filter(|index| Some(*index) != self.current_index)
            .collect();
        order.sort_by_cached_key(|_| uuid::Uuid::new_v4());
        if let Some(current) = self.current_index {
            order.insert(0, current);
        }
        self.shuffle_order = Some(order);
    }

    fn order(&self, wave: bool) -> Option<&[usize]> {
        self.shuffle_order.as_deref().filter(|_| !wave)
    }

    fn position_in_order(&self, wave: bool) -> Option<usize> {
        let current = self.current_index?;
        match self.order(wave) {
            Some(order) => order.iter().position(|&index| index == current),
            None => Some(current),
        }
    }

    fn index_in_order(&self, position: usize, wave: bool) -> Option<usize> {
        self.order(wave)
            .map_or(Some(position), |order| order.get(position).copied())
    }

    pub fn tracks(&self) -> &[Track] {
        &self.tracks
    }

    pub fn current(&self) -> Option<&Track> {
        self.current_index.and_then(|i| self.tracks.get(i))
    }

    pub fn current_index(&self) -> Option<usize> {
        self.current_index
    }

    pub fn select(&mut self, index: usize) -> Option<&Track> {
        if index < self.tracks.len() {
            self.current_index = Some(index);
            self.tracks.get(index)
        } else {
            None
        }
    }

    fn next_index(&self, automatic: bool, wave: bool) -> Option<usize> {
        if self.tracks.is_empty() {
            return None;
        }
        let position = match (self.position_in_order(wave), self.repeat) {
            (Some(i), RepeatMode::One) if automatic => Some(i),
            (Some(i), _) if i + 1 < self.tracks.len() => Some(i + 1),
            (Some(_), RepeatMode::All) if !wave => Some(0),
            (None, _) => Some(0),
            _ => None,
        }?;
        self.index_in_order(position, wave)
    }

    pub fn peek_next(&self, wave: bool) -> Option<&Track> {
        self.next_index(true, wave).and_then(|i| self.tracks.get(i))
    }

    pub fn remaining_after_current(&self) -> usize {
        match self.current_index {
            Some(i) if i + 1 < self.tracks.len() => self.tracks.len() - 1 - i,
            _ => 0,
        }
    }

    pub fn next(&mut self, automatic: bool, wave: bool) -> Option<&Track> {
        let next = self.next_index(automatic, wave);
        if next.is_some() || !wave {
            self.current_index = next;
        }
        next.and_then(|index| self.tracks.get(index))
    }

    pub fn prev(&mut self, wave: bool) -> Option<&Track> {
        if self.tracks.is_empty() {
            return None;
        }
        let position = match (self.position_in_order(wave), self.repeat) {
            (Some(i), _) if i > 0 => i - 1,
            (Some(0), RepeatMode::All) => self.tracks.len() - 1,
            _ => 0,
        };
        self.current_index = self.index_in_order(position, wave);
        self.current()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn track(id: &str) -> Track {
        Track {
            id: id.into(),
            ..Track::default()
        }
    }

    #[test]
    fn wave_waits_at_end_and_starts_the_first_new_track() {
        let mut queue = PlayQueue::default();
        queue.set_tracks(vec![track("old"), track("last")], Some(1));
        queue.set_repeat(RepeatMode::All);
        assert!(queue.next(false, true).is_none());
        assert_eq!(queue.current_index(), Some(1));
        assert_eq!(queue.remaining_after_current(), 0);
        assert_eq!(
            queue.append_unique_tracks(vec![track("last"), track("new"), track("new")]),
            1
        );
        assert_eq!(queue.next(false, true).map(|t| t.id.as_str()), Some("new"));
    }

    #[test]
    fn shuffle_keeps_current_respects_insert_next_and_restores_order() {
        let mut queue = PlayQueue::default();
        queue.set_tracks(
            vec![track("a"), track("b"), track("c"), track("d")],
            Some(1),
        );
        queue.toggle_shuffle();
        assert_eq!(queue.current().unwrap().id, "b");
        queue.insert_next(track("queued"));
        assert_eq!(queue.peek_next(false).unwrap().id, "queued");
        assert_eq!(queue.next(false, false).unwrap().id, "queued");
        assert_eq!(queue.prev(false).unwrap().id, "b");
        assert_eq!(queue.next(false, false).unwrap().id, "queued");
        let mut remaining = HashSet::new();
        for _ in 0..3 {
            assert!(remaining.insert(queue.next(false, false).unwrap().id.clone()));
        }
        assert_eq!(
            remaining,
            HashSet::from(["a".into(), "c".into(), "d".into()])
        );
        assert!(queue.next(false, false).is_none());
        queue.select(1);
        queue.toggle_shuffle();
        assert_eq!(queue.next(false, false).unwrap().id, "queued");
        assert_eq!(queue.next(false, false).unwrap().id, "c");
    }

    #[test]
    fn wave_preserves_recommendation_order_with_shuffle_preference() {
        let mut queue = PlayQueue::default();
        queue.toggle_shuffle();
        queue.set_tracks(vec![track("a"), track("b"), track("c")], Some(1));
        assert_eq!(queue.peek_next(true).unwrap().id, "c");
        assert_eq!(queue.next(false, true).unwrap().id, "c");
        assert_eq!(queue.prev(true).unwrap().id, "b");
        assert!(queue.is_shuffled());
    }

    #[test]
    fn repeat_one_applies_to_automatic_advance_only() {
        let mut queue = PlayQueue::default();
        queue.set_tracks(vec![track("first"), track("second")], Some(0));
        queue.set_repeat(RepeatMode::One);
        assert_eq!(
            queue.next(true, false).map(|t| t.id.as_str()),
            Some("first")
        );
        assert_eq!(
            queue.next(false, false).map(|t| t.id.as_str()),
            Some("second")
        );
    }

    #[test]
    fn edits_keep_the_active_occurrence_even_when_track_ids_repeat() {
        let mut queue = PlayQueue::default();
        queue.set_tracks(vec![track("same"), track("same"), track("next")], Some(1));
        assert!(queue.move_track(1, 0));
        assert_eq!(queue.current_index(), Some(0));
        assert!(queue.move_track(2, 0));
        assert_eq!(queue.current_index(), Some(1));
        assert!(queue.remove(0, false));
        assert_eq!(queue.current_index(), Some(0));
        assert!(queue.remove(0, false));
        assert_eq!(queue.current_index(), Some(0));
        assert_eq!(queue.current().unwrap().id, "same");
        assert!(queue.remove(0, false));
        assert_eq!(queue.current_index(), None);
    }

    #[test]
    fn queue_edits_keep_shuffle_indices_and_clear_pending_tracks() {
        let mut queue = PlayQueue {
            tracks: vec![track("a"), track("b"), track("c"), track("d")],
            current_index: Some(1),
            shuffle_order: Some(vec![1, 3, 0, 2]),
            ..PlayQueue::default()
        };
        assert!(queue.move_track(0, 2));
        assert_eq!(queue.current_index(), Some(0));
        assert_eq!(queue.peek_next(false).unwrap().id, "d");
        assert!(queue.remove(0, false));
        assert_eq!(queue.current().unwrap().id, "d");
        assert_eq!(queue.peek_next(false).unwrap().id, "c");
        queue.clear_pending();
        assert_eq!(queue.tracks().len(), 1);
        assert_eq!(queue.current_index(), Some(0));
        assert_eq!(queue.current().unwrap().id, "d");
        assert!(queue.is_shuffled());
        assert!(queue.peek_next(false).is_none());
    }
}
