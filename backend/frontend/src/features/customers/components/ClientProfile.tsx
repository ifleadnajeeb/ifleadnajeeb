import { useQuery } from '@tanstack/react-query';
import { X, Phone, Mail, Building, User, Calendar } from 'lucide-react';
import { api } from '@/shared/api/client';
import { WorkflowTracker } from './WorkflowTracker';
import { format } from 'date-fns';

interface Props {
  leadId: string | null; // We keep the name 'leadId' because LeadsPage uses it, but it can be a Customer ID
  onClose: () => void;
}

export function ClientProfile({ leadId, onClose }: Props) {
  // 1. Try to fetch the data. It might be a Lead or a Customer.
  const { data: profileData, isLoading, refetch } = useQuery({
    queryKey: ['client-profile', leadId],
    queryFn: async () => {
      if (!leadId) return null;
      try {
        // Try fetching as a Lead first
        const res = await api.get(`/leads/${leadId}`);
        return { type: 'lead', ...res.data.data };
      } catch (err: any) {
        if (err?.response?.status === 404) {
          // If not a lead, fetch as a Customer
          const res = await api.get(`/customers/${leadId}`);
          return { type: 'customer', ...res.data.data };
        }
        throw err;
      }
    },
    enabled: !!leadId,
  });

  // 2. If it's a lead that has been converted to a customer, fetch the customer details for the workflow
  const customerId = profileData?.type === 'lead' ? profileData.customerId : (profileData?.type === 'customer' ? profileData.id : null);
  
  const { data: customerData, refetch: refetchCustomer } = useQuery({
    queryKey: ['customer-data', customerId],
    queryFn: async () => {
      if (!customerId) return null;
      const res = await api.get(`/customers/${customerId}`);
      return res.data.data;
    },
    enabled: !!customerId,
  });

  if (!leadId) return null;

  return (
    <div className="fixed inset-0 bg-black/50 z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div 
        className="bg-white rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-ink-border flex items-center justify-between bg-ink-bg/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-brand-light text-brand flex items-center justify-center text-[16px] font-bold">
              {profileData?.name?.charAt(0) || <User className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-[18px] font-bold text-ink">{isLoading ? 'Loading...' : profileData?.name}</h2>
              <p className="text-[13px] text-ink-muted uppercase">{profileData?.type}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white rounded-md text-ink-muted transition-colors border border-transparent hover:border-ink-border">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          {isLoading && <div className="text-center text-ink-muted py-10">Loading profile details...</div>}

          {!isLoading && profileData && (
            <>
              {/* Contact Details Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 flex items-center gap-3">
                  <Phone className="w-5 h-5 text-gray-400" />
                  <div>
                    <p className="text-[11px] text-gray-500 uppercase font-semibold">Phone</p>
                    <p className="text-[14px] font-medium text-ink">{profileData.phone || '—'}</p>
                  </div>
                </div>

                <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 flex items-center gap-3">
                  <Mail className="w-5 h-5 text-gray-400" />
                  <div>
                    <p className="text-[11px] text-gray-500 uppercase font-semibold">Email</p>
                    <p className="text-[14px] font-medium text-ink">{profileData.email || '—'}</p>
                  </div>
                </div>

                <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 flex items-center gap-3">
                  <Building className="w-5 h-5 text-gray-400" />
                  <div>
                    <p className="text-[11px] text-gray-500 uppercase font-semibold">Company</p>
                    <p className="text-[14px] font-medium text-ink">{profileData.company || '—'}</p>
                  </div>
                </div>

                <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 flex items-center gap-3">
                  <Calendar className="w-5 h-5 text-gray-400" />
                  <div>
                    <p className="text-[11px] text-gray-500 uppercase font-semibold">Added On</p>
                    <p className="text-[14px] font-medium text-ink">
                      {profileData.createdAt ? format(new Date(profileData.createdAt), 'dd MMM yyyy') : '—'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Notes */}
              {profileData.notes && (
                <div>
                  <h3 className="text-[13px] font-semibold text-gray-500 uppercase mb-2">Notes</h3>
                  <p className="text-[14px] text-ink bg-gray-50 p-4 rounded-xl border border-gray-100 whitespace-pre-wrap">
                    {profileData.notes}
                  </p>
                </div>
              )}

              {/* Workflow Tracker (Only shows if this is a Customer, or a Lead that has been converted to a Customer) */}
              {customerData && (
                <div className="border-t border-ink-border pt-6">
                  <WorkflowTracker 
                    customer={customerData} 
                    onUpdate={() => {
                      refetchCustomer();
                      refetch();
                    }} 
                  />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}