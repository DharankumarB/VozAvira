import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Building2, Plus } from 'lucide-react';
import { useAuth } from '@/providers/AuthContext';
import { fetchMyHospitalApplications } from '@/services/api';
import { Badge, Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PaginationControls } from '@/components/ui/Pagination';
import { EmptyState, ErrorState, LoadingCards, PageHeader } from '@/components/ui/States';
import { friendlyErrorMessage } from '@/utils/authErrors';
import {
  APPLICATION_STATUS_LABELS,
  applicationStatusTone,
  formatDate,
  organizationTypeLabel,
} from '@/utils/organization';
import { useActiveHospital } from '@/hooks/useActiveHospital';

/**
 * Applicant application dashboard (Phase 2.1): the signed-in user's own
 * onboarding applications with live server status and next actions.
 */
export function ApplicantApplicationsPage() {
  const { refreshProfile } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { setActiveHospitalId } = useActiveHospital('hospital');
  const [page, setPage] = useState(1);

  const applications = useQuery({
    queryKey: ['my-hospital-applications', page],
    queryFn: () => fetchMyHospitalApplications({ page, pageSize: 10 }),
    retry: false,
  });

  const openWorkspace = async (hospitalId: string) => {
    setActiveHospitalId(hospitalId);
    await refreshProfile();
    await queryClient.invalidateQueries({ queryKey: ['hospital', hospitalId] });
    navigate('/hospital/overview');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hospital Applications"
        description="Applications you have started to register a healthcare organization with VozAvira. Submitting an application does not guarantee approval."
        action={
          <Link to="/patient/hospital-applications/new" className="contents">
            <Button type="button">
              <Plus className="h-4 w-4" aria-hidden="true" /> New application
            </Button>
          </Link>
        }
      />

      {applications.isPending ? (
        <LoadingCards count={2} />
      ) : applications.isError ? (
        <ErrorState
          title="We could not load your applications"
          message={friendlyErrorMessage(applications.error)}
          onRetry={() => void applications.refetch()}
        />
      ) : applications.data.items.length === 0 ? (
        <EmptyState
          title="No applications yet"
          message="You have not started a hospital onboarding application. Create one to register your hospital or clinic with VozAvira."
          action={
            <Link to="/patient/hospital-applications/new" className="contents">
              <Button type="button">Start an application</Button>
            </Link>
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-lavender/60 text-xs uppercase tracking-wide text-muted dark:bg-white/5">
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Organization
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Submitted
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Last updated
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Next action
                  </th>
                </tr>
              </thead>
              <tbody>
                {applications.data.items.map((application) => {
                  const editable =
                    application.status === 'DRAFT' || application.status === 'CHANGES_REQUESTED';
                  return (
                    <tr key={application.id} className="border-b border-line last:border-0">
                      <td className="px-5 py-3.5">
                        <span className="font-medium text-ink">{application.organizationName}</span>
                        <span className="block text-xs text-muted">
                          {organizationTypeLabel(application.organizationType)}
                        </span>
                      </td>
                      <td className="px-5 py-3.5">
                        <Badge tone={applicationStatusTone(application.status)}>
                          {APPLICATION_STATUS_LABELS[application.status]}
                        </Badge>
                      </td>
                      <td className="px-5 py-3.5 text-muted">
                        {formatDate(application.submittedAt)}
                      </td>
                      <td className="px-5 py-3.5 text-muted">
                        {formatDate(application.updatedAt)}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap gap-2">
                          <Link
                            to={`/patient/hospital-applications/${application.id}`}
                            className="contents"
                          >
                            <Button type="button" variant="secondary" size="sm">
                              {editable ? 'Continue draft' : 'View application'}
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </Link>
                          {application.status === 'APPROVED' && application.createdHospitalId ? (
                            <Button
                              type="button"
                              variant="teal"
                              size="sm"
                              onClick={() => void openWorkspace(application.createdHospitalId!)}
                            >
                              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Open hospital workspace
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-5 pb-4">
            <PaginationControls meta={applications.data.meta} onPageChange={setPage} />
          </div>
        </Card>
      )}
    </div>
  );
}
