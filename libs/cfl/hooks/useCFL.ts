import { useState, useEffect, useCallback } from 'react';
import { Trainer, CourseProgress } from '../types';
import { getTrainerProgress, reviewerTeam, getMyReviewerScope, type ReviewedGroup } from '../services/cflService';
import { REVIEWER_FLAG_KEY } from '@learner/utils/swadhaarReviewer';

export const useCFLTrainers = (tenantId: string) => {
  const [trainers, setTrainers] = useState<Trainer[]>([]);
  const [groups, setGroups] = useState<ReviewedGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchTrainers = useCallback(async () => {
    setLoading(true);
    try {
      // Task 19: every team view (Reviewer, District In-charge, ARM) is the server scope (GET hierarchy/my-scope):
      // the Learners of the groups this user is Reviewer of, as set in the admin group roles. Nothing is read
      // from a cohortId in browser storage, and when the scope cannot be loaded no other team is shown.
      const scope = await getMyReviewerScope();
      localStorage.setItem(REVIEWER_FLAG_KEY, String(scope.groups.length > 0));
      const team = await reviewerTeam(scope);

      setTrainers(team.learners);
      setGroups(team.groups);
      setError(null);
    } catch (err) {
      console.warn('Could not load the team (my-scope):', err);
      setTrainers([]);
      setGroups([]);
      setError('Failed to fetch trainers');
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    fetchTrainers();
  }, [fetchTrainers]);

  return { trainers, groups, loading, error, refresh: fetchTrainers };
};

export const useTrainerProgress = (trainerId: string, tenantId: string) => {
  const [progress, setProgress] = useState<CourseProgress[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (trainerId && tenantId) {
      setLoading(true);
      getTrainerProgress(trainerId, tenantId).then((data) => {
        setProgress(data);
        setLoading(false);
      });
    }
  }, [trainerId, tenantId]);

  return { progress, loading };
};
